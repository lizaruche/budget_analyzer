import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { NormalizedOperation } from '../../src/domain/contracts';
import {
  enrichOperation,
  matchOperation,
  matchOperations,
  operationFingerprint,
  strongOperationKey,
  type StoredOperation,
} from '../../src/domain/operationMatching';

function operation(overrides: Partial<NormalizedOperation> = {}): NormalizedOperation {
  return {
    schemaVersion: '1.0.0',
    bank: 'rocket',
    accountNumber: 'sanitized-account',
    bookedDate: '2026-11-01',
    bookedTime: '12:00:00',
    timeZone: 'Europe/Moscow',
    amountKopecks: '-10000',
    description: 'TEST SHOP',
    bankOperationId: '12345678901',
    parserVersion: 'rocket-1',
    sourcePage: 1,
    ...overrides,
  };
}

function stored(value: NormalizedOperation, transactionId = 'transaction-1'): StoredOperation {
  return { transactionId, accountId: 'account-1', version: value };
}

describe('сопоставление операций', () => {
  it('распознаёт повтор по сильному ключу', () => {
    const current = operation();
    expect(strongOperationKey(current)).toContain('12345678901');
    expect(matchOperation(current, [stored(current)]).kind).toBe('duplicate');
  });

  it('сохраняет одинаковые покупки с разными банковскими ID', () => {
    const first = operation({ bankOperationId: '12345678901' });
    const second = operation({ bankOperationId: '12345678902' });
    expect(matchOperation(second, [stored(first)]).kind).toBe('new');
  });

  it('обогащает описание и дополнительные поля с историей исходной версии', () => {
    const current = operation({ description: 'SHORT' });
    const candidate = operation({ description: 'SHORT EXTENDED', merchant: 'TEST', mcc: '5812' });
    const match = matchOperation(candidate, [stored(current)]);
    expect(match.kind).toBe('enrichment');
    const merged = enrichOperation(candidate, stored(current));
    expect(merged.description).toBe('SHORT EXTENDED');
    expect(merged.merchant).toBe('TEST');
    expect(merged.amountKopecks).toBe(current.amountKopecks);
  });

  it('не заменяет изменённые финансовые поля', () => {
    const current = operation();
    const candidate = operation({ amountKopecks: '-20000' });
    const match = matchOperation(candidate, [stored(current)]);
    expect(match.kind).toBe('conflict');
    expect(match.reason).toBe('financial-fields-changed');
  });

  it('запрещает слияние неоднозначной операции без ID', () => {
    const candidate = operation({ bankOperationId: undefined });
    const existing = [stored(operation({ bankOperationId: '10000000001' }), 'one'), stored(operation({ bankOperationId: '10000000002' }), 'two')];
    expect(matchOperation(candidate, existing).reason).toBe('ambiguous-match');
  });

  it('использует точный резервный отпечаток только для повтора', () => {
    const current = operation({ bankOperationId: undefined });
    const candidate = operation({ bankOperationId: undefined });
    expect(operationFingerprint(candidate)).toBe(operationFingerprint(current));
    expect(matchOperation(candidate, [stored(current)]).kind).toBe('duplicate');
  });

  it('property: повтор и перемешивание не меняют сопоставление', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 50 }), fc.integer({ min: 0, max: 20 }), (id, shuffleSeed) => {
      const current = operation({ bankOperationId: String(id).padStart(11, '0') });
      const others = Array.from({ length: 5 }, (_, index) => operation({ bankOperationId: `9${index}00000000${id}` }));
      const source = [current, ...others];
      const shuffled = [...source].sort((left, right) => ((left.bankOperationId!.charCodeAt(0) + shuffleSeed) % 7) - ((right.bankOperationId!.charCodeAt(0) + shuffleSeed) % 7));
      const expected = matchOperation(current, source.map((value) => stored(value, `transaction-${value.bankOperationId}`)));
      const actual = matchOperation(current, shuffled.map((value) => stored(value, `transaction-${value.bankOperationId}`)));
      expect(actual.kind).toBe('duplicate');
      expect(actual.existing?.transactionId).toBe(expected.existing?.transactionId);
    }));
  });

  it('property: порядок кандидатов не влияет на их классификацию', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 30 }), (id) => {
      const current = operation({ bankOperationId: String(id).padStart(11, '0') });
      const candidate = operation({ bankOperationId: String(id + 100).padStart(11, '0') });
      const existing = [stored(current)];
      const direct = matchOperations([current, candidate], existing).map((match) => match.kind);
      const reversed = matchOperations([candidate, current], existing).map((match) => match.kind).reverse();
      expect(reversed).toEqual(direct);
    }));
  });
});
