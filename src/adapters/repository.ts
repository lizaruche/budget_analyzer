import type { Account, BalanceSnapshot, Transaction, TransactionVersion } from '../domain/models';
import { BudgetDatabase } from './db';

export class ModelRepository {
  constructor(readonly db: BudgetDatabase) {}

  async addAccount(account: Account): Promise<void> {
    await this.db.accounts.add(account);
    await this.incrementRevision();
  }

  async listAccounts(): Promise<Account[]> {
    return this.db.accounts.toArray();
  }

  async addBalanceSnapshot(snapshot: BalanceSnapshot): Promise<void> {
    if (!await this.db.accounts.get(snapshot.accountId)) throw new Error('ACCOUNT_NOT_FOUND');
    await this.db.balanceSnapshots.add(snapshot);
    await this.incrementRevision();
  }

  async putTransactionWithVersion(transaction: Transaction, version: TransactionVersion): Promise<void> {
    if (transaction.id !== version.transactionId || transaction.accountId !== version.accountId) {
      throw new Error('TRANSACTION_RELATION_MISMATCH');
    }
    await this.exclusive(async () => {
      if (!await this.db.accounts.get(transaction.accountId)) throw new Error('ACCOUNT_NOT_FOUND');
      if (!await this.db.statementImports.get(version.statementImportId)) throw new Error('IMPORT_NOT_FOUND');
      await this.db.transactionVersions.put(version);
      await this.db.transactions.put({ ...transaction, currentVersionId: version.id });
      await this.incrementRevision();
    });
  }

  async exclusive<T>(work: () => Promise<T>): Promise<T> {
    return this.db.transaction('rw', this.db.tables, work);
  }

  async incrementRevision(): Promise<void> {
    const current = await this.db.backupState.get('current');
    await this.db.backupState.put({
      id: 'current',
      lastExportAt: current?.lastExportAt,
      lastExportedRevision: current?.lastExportedRevision ?? 0,
      currentRevision: (current?.currentRevision ?? 0) + 1,
      persistentStorage: current?.persistentStorage ?? 'unknown',
    });
  }

  async clear(): Promise<void> {
    await this.exclusive(async () => {
      await Promise.all(this.db.tables.map((table) => table.clear()));
    });
  }
}
