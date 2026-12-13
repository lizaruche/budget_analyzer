import type { Schedule } from './calendar';

export type MoneyString = string;
export type AnalysisStatus = 'yes' | 'no' | 'insufficient-data';

export interface NormalizedOperation {
  schemaVersion: '1.0.0';
  bank: 'sber' | 'rocket';
  accountNumber: string;
  bookedDate: string;
  bookedTime: string;
  timeZone: string;
  amountKopecks: MoneyString;
  description: string;
  bankOperationId?: string;
  authorizationCode?: string;
  balanceAfterKopecks?: MoneyString;
  parserVersion: string;
  sourcePage: number;
  category?: string;
  merchant?: string;
  mcc?: string;
}

export interface SnapshotAccount {
  id: string;
  kind: 'debit' | 'credit' | 'savings' | 'cash';
  amountKopecks: MoneyString;
  asOfDate: string;
  confirmed: boolean;
  minimumBalanceKopecks: MoneyString;
  reservedKopecks: MoneyString;
}

export interface SnapshotObligation {
  id: string;
  accountId: string;
  name: string;
  direction: 'payment' | 'income';
  amountKopecks: MoneyString;
  schedule: Schedule;
  certainty: 'confirmed' | 'assumed';
}

export interface MonthlyHistory {
  month: string;
  incomeKopecks: MoneyString;
  essentialExpensesKopecks: MoneyString;
  discretionaryExpensesKopecks: MoneyString;
  obligationPaymentsKopecks: MoneyString;
  reserveContributionsKopecks: MoneyString;
}

export interface CreditAccountSnapshot {
  accountId: string;
  limitKopecks: MoneyString;
  debtKopecks: MoneyString;
  gracePeriodEnd?: string;
  minimumPaymentKopecks: MoneyString;
  interestRateBasisPoints?: MoneyString;
  feeKopecks: MoneyString;
  confirmed: boolean;
}

export interface FinancialSnapshot {
  schemaVersion: '1.0.0';
  asOfDate: string;
  timeZone: string;
  accountsComplete: boolean;
  accounts: SnapshotAccount[];
  obligations: SnapshotObligation[];
  monthlyHistory: MonthlyHistory[];
  creditAccounts: CreditAccountSnapshot[];
}

export interface PurchaseScenario {
  kind: 'purchase';
  id: string;
  name: string;
  amountKopecks: MoneyString;
  purchaseDate: string;
  paymentMethods: Array<'own-funds' | 'credit-card'>;
  creditAccountId?: string;
  allowLifestyleChanges: boolean;
}

export interface MortgageScenario {
  kind: 'mortgage';
  id: string;
  targetPaymentKopecks?: MoneyString;
  allowLifestyleChanges: boolean;
}

export type Scenario = PurchaseScenario | MortgageScenario;

export interface ResultReason {
  code: string;
  text: string;
  amountKopecks?: MoneyString;
  date?: string;
  sourceIds: string[];
}

export interface PlannedPayment {
  date: string;
  amountKopecks: MoneyString;
  accountId: string;
  purpose: 'purchase' | 'credit-repayment' | 'saving' | 'mortgage';
}

export interface AnalysisPlan {
  kind: 'own-funds' | 'credit-card' | 'saving' | 'mortgage';
  payments: PlannedPayment[];
  maximumAmountKopecks?: MoneyString;
  sustainablePaymentKopecks?: MoneyString;
  monthlyGapKopecks?: MoneyString;
}

export interface AnalysisMetric {
  key: string;
  valueKopecks: MoneyString;
  sourceIds: string[];
}

export interface AnalysisResult {
  schemaVersion: '1.0.0';
  algorithmVersion: string;
  createdAt: string;
  status: AnalysisStatus;
  scenario: Scenario;
  reasons: ResultReason[];
  plan?: AnalysisPlan;
  alternatives: AnalysisPlan[];
  metrics: AnalysisMetric[];
  assumptions: Array<{ id: string; text: string; sourceIds: string[] }>;
  dataIssues: string[];
}

export interface GoldenVector {
  id: string;
  description: string;
  snapshot: FinancialSnapshot;
  scenario: Scenario;
  expected: AnalysisResult;
}
