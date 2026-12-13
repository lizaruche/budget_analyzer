import type { NormalizedOperation } from './contracts';

export interface StoredOperation {
  transactionId: string;
  accountId: string;
  version: NormalizedOperation;
}

export type MatchKind = 'new' | 'duplicate' | 'enrichment' | 'conflict';

export interface OperationMatch {
  kind: MatchKind;
  candidate: NormalizedOperation;
  existing?: StoredOperation;
  reason?: 'financial-fields-changed' | 'ambiguous-match';
}

function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');
}

export function strongOperationKey(operation: NormalizedOperation): string | undefined {
  if (operation.bank === 'sber' && operation.authorizationCode) {
    return `${operation.bank}:${operation.accountNumber}:${operation.bookedDate}:${operation.authorizationCode}`;
  }
  if (operation.bank === 'rocket' && operation.bankOperationId) {
    return `${operation.bank}:${operation.accountNumber}:${operation.bankOperationId}`;
  }
  return undefined;
}

export function operationFingerprint(operation: NormalizedOperation): string {
  return [
    operation.bank,
    operation.accountNumber,
    operation.bookedDate,
    operation.bookedTime,
    operation.amountKopecks,
    normalizeText(operation.description),
  ].join('|');
}

function financialFieldsEqual(left: NormalizedOperation, right: NormalizedOperation): boolean {
  return left.bank === right.bank
    && left.accountNumber === right.accountNumber
    && left.bookedDate === right.bookedDate
    && left.bookedTime === right.bookedTime
    && left.timeZone === right.timeZone
    && left.amountKopecks === right.amountKopecks;
}

function optionalFieldsEqual(left: NormalizedOperation, right: NormalizedOperation): boolean {
  return left.description === right.description
    && left.category === right.category
    && left.merchant === right.merchant
    && left.mcc === right.mcc
    && left.balanceAfterKopecks === right.balanceAfterKopecks;
}

export function matchOperation(candidate: NormalizedOperation, existing: StoredOperation[]): OperationMatch {
  const strongKey = strongOperationKey(candidate);
  if (strongKey) {
    const matches = existing.filter((stored) => strongOperationKey(stored.version) === strongKey);
    if (matches.length > 1) return { kind: 'conflict', candidate, reason: 'ambiguous-match' };
    if (matches.length === 1) {
      const match = matches[0]!;
      if (!financialFieldsEqual(candidate, match.version)) return { kind: 'conflict', candidate, existing: match, reason: 'financial-fields-changed' };
      return { kind: optionalFieldsEqual(candidate, match.version) ? 'duplicate' : 'enrichment', candidate, existing: match };
    }
    return { kind: 'new', candidate };
  }

  const fingerprint = operationFingerprint(candidate);
  const exact = existing.filter((stored) => operationFingerprint(stored.version) === fingerprint);
  if (exact.length === 1) return { kind: 'duplicate', candidate, existing: exact[0] };
  if (exact.length > 1) return { kind: 'conflict', candidate, reason: 'ambiguous-match' };

  const near = existing.filter((stored) => stored.version.accountNumber === candidate.accountNumber
    && stored.version.bookedDate === candidate.bookedDate
    && stored.version.bookedTime === candidate.bookedTime
    && stored.version.amountKopecks === candidate.amountKopecks);
  if (near.length) return { kind: 'conflict', candidate, reason: 'ambiguous-match' };
  return { kind: 'new', candidate };
}

export function matchOperations(candidates: NormalizedOperation[], existing: StoredOperation[]): OperationMatch[] {
  return candidates.map((candidate) => matchOperation(candidate, existing));
}

export function enrichOperation(candidate: NormalizedOperation, existing: StoredOperation): NormalizedOperation {
  if (!financialFieldsEqual(candidate, existing.version)) throw new Error('FINANCIAL_CONFLICT');
  const current = existing.version;
  return {
    ...current,
    description: candidate.description.length > current.description.length ? candidate.description : current.description,
    bankOperationId: candidate.bankOperationId ?? current.bankOperationId,
    authorizationCode: candidate.authorizationCode ?? current.authorizationCode,
    balanceAfterKopecks: candidate.balanceAfterKopecks ?? current.balanceAfterKopecks,
    parserVersion: candidate.parserVersion,
    sourcePage: candidate.sourcePage,
    category: candidate.category ?? current.category,
    merchant: candidate.merchant ?? current.merchant,
    mcc: candidate.mcc ?? current.mcc,
  };
}
