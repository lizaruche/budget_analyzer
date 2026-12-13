import Dexie, { type Table } from 'dexie';
import type {
  Account,
  AnalysisResultRecord,
  AppSettings,
  Assumption,
  BackupState,
  BalanceSnapshot,
  CashFlowEvent,
  CreditTerms,
  Obligation,
  ReserveRule,
  StatementImport,
  Transaction,
  TransactionVersion,
  TransferLink,
} from '../domain/models';

export interface Attachment {
  id: string;
  statementImportId: string;
  fileName: string;
  contentType: 'application/pdf';
  data: Blob;
}

export class BudgetDatabase extends Dexie {
  accounts!: Table<Account, string>;
  balanceSnapshots!: Table<BalanceSnapshot, string>;
  transactions!: Table<Transaction, string>;
  transactionVersions!: Table<TransactionVersion, string>;
  statementImports!: Table<StatementImport, string>;
  attachments!: Table<Attachment, string>;
  transferLinks!: Table<TransferLink, string>;
  obligations!: Table<Obligation, string>;
  cashFlowEvents!: Table<CashFlowEvent, string>;
  reserveRules!: Table<ReserveRule, string>;
  creditTerms!: Table<CreditTerms, string>;
  assumptions!: Table<Assumption, string>;
  analysisResults!: Table<AnalysisResultRecord, string>;
  backupState!: Table<BackupState, string>;
  settings!: Table<AppSettings, string>;

  constructor(name = 'budget-analyzer') {
    super(name);
    this.version(1).stores({
      accounts: 'id, &bankAccountKey, kind',
      balanceSnapshots: 'id, accountId, asOfDate, statementImportId',
      transactions: 'id, accountId, currentVersionId',
      transactionVersions: 'id, transactionId, accountId, statementImportId, fingerprint, bankOperationId',
      statementImports: 'id, fileSha256, accountNumber, periodEnd',
      attachments: 'id, statementImportId',
      transferLinks: 'id, outgoingTransactionId, incomingTransactionId, status',
      obligations: 'id, accountId',
      cashFlowEvents: 'id, accountId, date',
      reserveRules: 'id, accountId',
      creditTerms: 'id, &accountId',
      assumptions: 'id, key',
      analysisResults: 'id, createdAt',
      backupState: 'id',
      settings: 'id',
    });
  }
}

export const database = new BudgetDatabase();
