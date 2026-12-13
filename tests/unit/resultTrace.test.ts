import { describe, expect, it } from 'vitest';
import type { FinancialSnapshot, PurchaseScenario } from '../../src/domain/contracts';
import { analyzeOwnFundsPurchase } from '../../src/domain/affordability';
import { evaluateScenario, validateAnalysisTrace } from '../../src/application/scenario';

function snapshot(overrides: Partial<FinancialSnapshot> = {}): FinancialSnapshot {
  return {
    schemaVersion: '1.0.0',
    asOfDate: '2026-01-01',
    timeZone: 'Asia/Yekaterinburg',
    accountsComplete: true,
    accounts: [{ id: 'account-1', kind: 'debit', amountKopecks: '20000000', asOfDate: '2026-01-01', confirmed: true, minimumBalanceKopecks: '0', reservedKopecks: '0' }],
    obligations: [],
    monthlyHistory: ['2025-10', '2025-11', '2025-12'].map((month) => ({ month, incomeKopecks: '0', essentialExpensesKopecks: '0', discretionaryExpensesKopecks: '0', obligationPaymentsKopecks: '0', reserveContributionsKopecks: '0' })),
    creditAccounts: [],
    ...overrides,
  };
}

function scenario(amountKopecks: string): PurchaseScenario {
  return { kind: 'purchase', id: 'purchase-1', name: 'Тестовая покупка', amountKopecks, purchaseDate: '2026-01-15', paymentMethods: ['own-funds'], allowLifestyleChanges: false };
}

describe('трассировка результатов анализа', () => {
  it('да: содержит план, метрики и источники', () => {
    const result = analyzeOwnFundsPurchase(snapshot(), scenario('12000000'), '2026-01-01T00:00:00Z');
    expect(result.status).toBe('yes');
    expect(() => validateAnalysisTrace(result)).not.toThrow();
    expect(result).toMatchSnapshot();
  });

  it('нет: содержит причину, альтернативу и источники сумм', () => {
    const result = analyzeOwnFundsPurchase(snapshot({ accounts: [{ id: 'account-1', kind: 'debit', amountKopecks: '200000', asOfDate: '2026-01-01', confirmed: true, minimumBalanceKopecks: '50000', reservedKopecks: '0' }] }), scenario('200000'), '2026-01-01T00:00:00Z');
    expect(result.status).toBe('no');
    expect(() => validateAnalysisTrace(result)).not.toThrow();
    expect(result).toMatchSnapshot();
  });

  it('недостаточно данных: перечисляет пробелы', () => {
    const result = evaluateScenario(snapshot({ accountsComplete: false, accounts: [], monthlyHistory: [] }), scenario('12000000'));
    expect(result.status).toBe('insufficient-data');
    expect(result.dataIssues).toEqual(expect.arrayContaining(['ACCOUNTS_INCOMPLETE', 'INSUFFICIENT_HISTORY']));
    expect(result).toMatchSnapshot();
  });

  it('не принимает числовую причину без источника', () => {
    const result = analyzeOwnFundsPurchase(snapshot(), scenario('12000000'), '2026-01-01T00:00:00Z');
    result.reasons.push({ code: 'UNTRACED', text: 'Нет источника', amountKopecks: '1', sourceIds: [] });
    expect(() => validateAnalysisTrace(result)).toThrow('MISSING_REASON_SOURCE:UNTRACED');
  });
});
