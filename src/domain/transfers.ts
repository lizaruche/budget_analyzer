import { daysBetween } from './calendar';
import type { Transaction, TransactionVersion } from './models';

export interface TransferCandidate {
  outgoingTransactionId: string;
  incomingTransactionId: string;
}

export function isTransferDescription(description: string): boolean {
  return /перевод|перечисление|сбп/i.test(description);
}

export function transferCandidates(rows: Array<{ transaction: Transaction; version: TransactionVersion }>): TransferCandidate[] {
  const outgoing = rows.filter((row) => row.version.amountKopecks.startsWith('-') && isTransferDescription(row.version.description));
  const incoming = rows.filter((row) => !row.version.amountKopecks.startsWith('-') && isTransferDescription(row.version.description));
  return outgoing.flatMap((out) => incoming.filter((inc) => out.transaction.accountId !== inc.transaction.accountId
    && out.version.amountKopecks === `-${inc.version.amountKopecks}`
    && Math.abs(daysBetween(out.version.bookedDate, inc.version.bookedDate)) <= 3).map((inc) => ({
    outgoingTransactionId: out.transaction.id,
    incomingTransactionId: inc.transaction.id,
  })));
}

export function cashFlowTotals(rows: Array<{ transaction: Transaction; version: TransactionVersion }>): { incomeKopecks: string; expenseKopecks: string } {
  let income = 0n;
  let expense = 0n;
  for (const row of rows) {
    const amount = BigInt(row.version.amountKopecks);
    if (row.transaction.classification.flow === 'income') income += amount > 0n ? amount : 0n;
    if (row.transaction.classification.flow === 'expense') expense += amount < 0n ? -amount : 0n;
  }
  return { incomeKopecks: income.toString(), expenseKopecks: expense.toString() };
}
