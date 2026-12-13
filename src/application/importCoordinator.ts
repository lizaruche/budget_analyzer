import type { BankStatement } from '../adapters/statementAnalyzer';
import type { BudgetDatabase } from '../adapters/db';
import { sha256Hex } from '../adapters/fileSha256';
import type { ModelRepository } from '../adapters/repository';
import type { NormalizedOperation } from '../domain/contracts';
import type { Account, StatementImport, Transaction, TransactionVersion } from '../domain/models';
import { enrichOperation, matchOperation, operationFingerprint, type OperationMatch, type StoredOperation } from '../domain/operationMatching';

export type ConflictResolution = 'keep-existing' | 'accept-candidate';

export interface ImportPreview {
  id: string;
  fileName: string;
  fileSha256: string;
  statement: BankStatement;
  matches: OperationMatch[];
  requiresWarningAcceptance: boolean;
}

export interface ConfirmImportOptions {
  acceptWarnings?: boolean;
  resolutions?: Record<string, ConflictResolution>;
  keepPdf?: Blob;
}

interface PendingImport extends ImportPreview {
  importedAt: string;
}

export class ImportCoordinator {
  private readonly pending = new Map<string, PendingImport>();

  constructor(
    private readonly repository: ModelRepository,
    private readonly analyze: (data: Uint8Array) => Promise<BankStatement>,
    private readonly ids: () => string = crypto.randomUUID.bind(crypto),
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  get db(): BudgetDatabase {
    return this.repository.db;
  }

  async prepare(data: Uint8Array, fileName: string): Promise<ImportPreview> {
    const [statement, fileSha256] = await Promise.all([this.analyze(data), sha256Hex(data)]);
    const existing = await this.existingOperations();
    const preview: PendingImport = {
      id: this.ids(),
      fileName,
      fileSha256,
      statement,
      matches: statement.operations.map((candidate) => matchOperation(candidate, existing)),
      requiresWarningAcceptance: statement.checks.some((check) => check.status !== 'passed'),
      importedAt: this.now(),
    };
    this.pending.set(preview.id, preview);
    return preview;
  }

  cancel(previewId: string): void {
    this.pending.delete(previewId);
  }

  async confirm(previewId: string, options: ConfirmImportOptions = {}): Promise<{ transactionCount: number; versionCount: number }> {
    const preview = this.pending.get(previewId);
    if (!preview) throw new Error('IMPORT_PREVIEW_NOT_FOUND');
    if (preview.requiresWarningAcceptance && !options.acceptWarnings) throw new Error('IMPORT_WARNINGS_NOT_ACCEPTED');
    for (const match of preview.matches) {
      if (match.kind === 'conflict' && !options.resolutions?.[operationFingerprint(match.candidate)]) {
        throw new Error('IMPORT_CONFLICTS_NOT_RESOLVED');
      }
    }

    await this.repository.exclusive(async () => {
      const statementImportId = preview.id;
      const account = await this.findOrCreateAccount(preview.statement, statementImportId);
      const statementImport: StatementImport = {
        id: statementImportId,
        fileName: preview.fileName,
        fileSha256: preview.fileSha256,
        bank: preview.statement.bank,
        accountNumber: preview.statement.accountNumber,
        periodStart: preview.statement.periodStart,
        periodEnd: preview.statement.periodEnd,
        importedAt: preview.importedAt,
        parserVersion: `${preview.statement.bank}-1`,
        status: 'confirmed',
        checks: preview.statement.checks,
      };
      await this.db.statementImports.add(statementImport);

      for (const match of preview.matches) {
        const resolution = match.kind === 'conflict' ? options.resolutions?.[operationFingerprint(match.candidate)] : undefined;
        if (match.kind === 'conflict' && resolution === 'keep-existing') continue;
        if (match.kind === 'duplicate' && match.existing) {
          await this.db.transactionVersions.add(this.toVersion(match.candidate, match.existing.transactionId, account.id, statementImportId));
          continue;
        }
        if ((match.kind === 'enrichment' || match.kind === 'conflict') && match.existing) {
          const operation = match.kind === 'enrichment' ? enrichOperation(match.candidate, match.existing) : match.candidate;
          const version = this.toVersion(operation, match.existing.transactionId, account.id, statementImportId);
          await this.db.transactionVersions.add(version);
          const current = await this.db.transactions.get(match.existing.transactionId);
          if (!current) throw new Error('TRANSACTION_NOT_FOUND');
          await this.db.transactions.put({ ...current, currentVersionId: version.id });
          continue;
        }
        const transactionId = this.ids();
        const version = this.toVersion(match.candidate, transactionId, account.id, statementImportId);
        const transaction: Transaction = {
          id: transactionId,
          accountId: account.id,
          currentVersionId: version.id,
          classification: {
            categoryId: 'other',
            flow: match.candidate.amountKopecks.startsWith('-') ? 'expense' : 'income',
            regularity: 'once',
            essential: false,
            oneOff: false,
            updatedBy: 'rule',
          },
        };
        await this.db.transactions.add(transaction);
        await this.db.transactionVersions.add(version);
      }

      await this.db.balanceSnapshots.add({
        id: this.ids(),
        accountId: account.id,
        amountKopecks: preview.statement.totals.closingBalanceKopecks,
        asOfDate: preview.statement.periodEnd,
        source: 'statement',
        statementImportId,
        createdAt: preview.importedAt,
      });
      if (options.keepPdf) {
        await this.db.attachments.add({
          id: this.ids(),
          statementImportId,
          fileName: preview.fileName,
          contentType: 'application/pdf',
          data: options.keepPdf,
        });
      }
      await this.repository.incrementRevision();
    });

    this.pending.delete(previewId);
    return { transactionCount: await this.db.transactions.count(), versionCount: await this.db.transactionVersions.count() };
  }

  private async existingOperations(): Promise<StoredOperation[]> {
    const [transactions, accounts] = await Promise.all([this.db.transactions.toArray(), this.db.accounts.toArray()]);
    const accountsById = new Map(accounts.map((account) => [account.id, account]));
    const result: StoredOperation[] = [];
    for (const transaction of transactions) {
      const version = await this.db.transactionVersions.get(transaction.currentVersionId);
      const account = accountsById.get(transaction.accountId);
      if (version && account) result.push({ transactionId: transaction.id, accountId: transaction.accountId, version: this.toNormalized(version, account) });
    }
    return result;
  }

  private async findOrCreateAccount(statement: BankStatement, timestamp: string): Promise<Account> {
    const existing = await this.db.accounts.get(statement.accountNumber);
    if (existing) return existing;
    const account: Account = {
      id: statement.accountNumber,
      bank: statement.bank,
      bankAccountKey: statement.accountNumber,
      name: statement.bank === 'sber' ? 'Сбербанк' : 'Рокетбанк',
      kind: 'debit',
      currency: 'RUB',
      confirmed: true,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.db.accounts.add(account);
    return account;
  }

  private toVersion(operation: NormalizedOperation, transactionId: string, accountId: string, statementImportId: string): TransactionVersion {
    return {
      id: this.ids(),
      transactionId,
      accountId,
      statementImportId,
      bookedDate: operation.bookedDate,
      bookedTime: operation.bookedTime,
      timeZone: operation.timeZone,
      amountKopecks: operation.amountKopecks,
      description: operation.description,
      bankOperationId: operation.bankOperationId,
      authorizationCode: operation.authorizationCode,
      balanceAfterKopecks: operation.balanceAfterKopecks,
      fingerprint: operationFingerprint(operation),
      parserVersion: operation.parserVersion,
      sourcePage: operation.sourcePage,
      category: operation.category,
      merchant: operation.merchant,
      mcc: operation.mcc,
    };
  }

  private toNormalized(version: TransactionVersion, account: Account): NormalizedOperation {
    return {
      schemaVersion: '1.0.0',
      bank: account.bank === 'rocket' ? 'rocket' : 'sber',
      accountNumber: account.bankAccountKey,
      bookedDate: version.bookedDate,
      bookedTime: version.bookedTime,
      timeZone: version.timeZone,
      amountKopecks: version.amountKopecks,
      description: version.description,
      bankOperationId: version.bankOperationId,
      authorizationCode: version.authorizationCode,
      balanceAfterKopecks: version.balanceAfterKopecks,
      parserVersion: version.parserVersion,
      sourcePage: version.sourcePage,
      category: version.category,
      merchant: version.merchant,
      mcc: version.mcc,
    };
  }
}
