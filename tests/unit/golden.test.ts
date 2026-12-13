import { describe, expect, it } from 'vitest';
import vector from '../../contracts/vectors/purchase-insufficient.json';
import { runGoldenVector, validateContract } from '../../src/application/golden';
import { evaluateScenario } from '../../src/application/scenario';
import type { GoldenVector } from '../../src/domain/contracts';

const golden = vector as GoldenVector;

describe('переносимые контракты', () => {
  it('валидирует нормализованную операцию', () => {
    expect(() => validateContract('normalized-operation', {
      schemaVersion: '1.0.0',
      bank: 'sber',
      accountNumber: 'sanitized',
      bookedDate: '2026-11-15',
      bookedTime: '12:00:00',
      timeZone: 'Europe/Moscow',
      amountKopecks: '-10050',
      description: 'Обезличенная операция',
      parserVersion: 'sber-1',
      sourcePage: 1,
    })).not.toThrow();
  });

  it('отклоняет денежное number и лишние поля', () => {
    expect(() => validateContract('scenario', {
      kind: 'purchase',
      id: 'purchase-1',
      name: 'Тест',
      amountKopecks: 12000000,
      purchaseDate: '2026-12-15',
      paymentMethods: ['own-funds'],
      allowLifestyleChanges: false,
    })).toThrow('CONTRACT_VALIDATION_FAILED');
  });

  it('прогоняет golden-вектор дважды с одинаковым результатом', () => {
    const result = runGoldenVector(golden, evaluateScenario);
    expect(result).toEqual(golden.expected);
  });
});
