import type { Schedule } from './calendar';

export type Currency = 'RUB';
export type AccountKind = 'debit' | 'credit' | 'savings' | 'cash';
export type SourceKind = 'statement' | 'manual' | 'calculated';

export interface Account {
  id: string;
  bank: 'sber' | 'rocket' | 'manual';
  bankAccountKey: string;
  name: string;
  kind: AccountKind;
  currency: Currency;
  confirmed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BalanceSnapshot {
  id: string;
  accountId: string;
  amountKopecks: string;
  asOfDate: string;
  source: SourceKind;
  statementImportId?: string;
  createdAt: string;
}

export interface TransactionClassification {
  categoryId: string;
  flow: 'income' | 'expense' | 'transfer' | 'credit' | 'refund';
  regularity: 'once' | 'recurring';
  essential: boolean;
  oneOff: boolean;
  updatedBy: 'user' | 'rule';
}

export interface Transaction {
  id: string;
  accountId: string;
  currentVersionId: string;
  classification: TransactionClassification;
}

export interface TransactionVersion {
  id: string;
  transactionId: string;
  accountId: string;
  statementImportId: string;
  bookedDate: string;
  bookedTime: string;
  timeZone: string;
  amountKopecks: string;
  description: string;
  bankOperationId?: string;
  authorizationCode?: string;
  balanceAfterKopecks?: string;
  fingerprint: string;
  parserVersion: string;
  sourcePage: number;
  category?: string;
  merchant?: string;
  mcc?: string;
}

export interface ImportCheck {
  code: 'totals' | 'balances' | 'structure';
  status: 'passed' | 'warning' | 'failed';
}

export interface StatementImport {
  id: string;
  fileName: string;
  fileSha256: string;
  bank: 'sber' | 'rocket';
  accountNumber: string;
  periodStart: string;
  periodEnd: string;
  importedAt: string;
  parserVersion: string;
  status: 'pending' | 'confirmed' | 'rejected';
  checks: ImportCheck[];
}

export interface TransferLink {
  id: string;
  outgoingTransactionId: string;
  incomingTransactionId: string;
  status: 'suggested' | 'confirmed' | 'unmatched';
}

export interface Obligation {
  id: string;
  accountId: string;
  name: string;
  direction: 'payment' | 'income';
  amountKopecks: string;
  schedule: Schedule;
  certainty: 'confirmed' | 'assumed';
  createdAt: string;
  updatedAt: string;
}

export interface CashFlowEvent {
  id: string;
  accountId: string;
  name: string;
  direction: 'payment' | 'income';
  amountKopecks: string;
  date: string;
  certainty: 'confirmed' | 'assumed';
}

export interface ReserveRule {
  id: string;
  accountId: string;
  name: string;
  kind: 'minimum-balance' | 'reserve' | 'goal';
  amountKopecks: string;
  allowUse: boolean;
}

export interface CreditTerms {
  id: string;
  accountId: string;
  limitKopecks: string;
  debtKopecks: string;
  gracePeriodEnd?: string;
  minimumPaymentKopecks: string;
  interestRateBasisPoints?: string;
  feeKopecks: string;
  confirmedAt?: string;
}

export interface Assumption {
  id: string;
  key: string;
  valueKopecks?: string;
  valueText?: string;
  rationale: string;
  source: SourceKind;
  confirmed: boolean;
  validFrom: string;
  validUntil?: string;
}

export interface AnalysisResultRecord {
  id: string;
  algorithmVersion: string;
  createdAt: string;
  payload: unknown;
}

export interface BackupState {
  id: 'current';
  lastExportAt?: string;
  lastExportedRevision: number;
  currentRevision: number;
  persistentStorage: 'unknown' | 'granted' | 'denied';
}

export interface AppSettings {
  id: 'current';
  accountsComplete: boolean;
  staleBalanceDays: number;
  timeZone: string;
}
