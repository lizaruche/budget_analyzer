import { describe, expect, it } from 'vitest';
import type { FinancialSnapshot, MonthlyHistory, PurchaseScenario } from '../../src/domain/contracts';
import { analyzeOwnFundsPurchase } from '../../src/domain/affordability';

const CREATED_AT = '2026-01-01T00:00:00Z';

function history(month: string, income: string, expenses: string): MonthlyHistory {
  return { month, incomeKopecks: income, essentialExpensesKopecks: expenses, discretionaryExpensesKopecks: '0', obligationPaymentsKopecks: '0', reserveContributionsKopecks: '0' };
}

function snapshot(overrides: Partial<FinancialSnapshot> = {}): FinancialSnapshot {
  return {
    schemaVersion: '1.0.0',
    asOfDate: '2026-01-01',
    timeZone: 'Asia/Yekaterinburg',
    accountsComplete: true,
    accounts: [{ id: 'account-1', kind: 'debit', amountKopecks: '20000000', asOfDate: '2026-01-01', confirmed: true, minimumBalanceKopecks: '0', reservedKopecks: '0' }],
    obligations: [],
    monthlyHistory: [history('2025-10', '0', '0'), history('2025-11', '0', '0'), history('2025-12', '0', '0')],
    creditAccounts: [],
    ...overrides,
  };
}

function scenario(amountKopecks: string, purchaseDate = '2026-01-15'): PurchaseScenario {
  return { kind: 'purchase', id: 'purchase-1', name: 'Тестовая покупка', amountKopecks, purchaseDate, paymentMethods: ['own-funds'], allowLifestyleChanges: false };
}

describe('покупка собственными средствами', () => {
  it('возвращает да для плана, который проходит все проверки', () => {
    const result = analyzeOwnFundsPurchase(snapshot(), scenario('12000000'), CREATED_AT);
    expect(result.status).toBe('yes');
    expect(result.plan?.payments[0]?.amountKopecks).toBe('12000000');
  });

  it('не разрешает покупку, если после неё не хватает на будущий платёж', () => {
    const result = analyzeOwnFundsPurchase(snapshot({
      accounts: [{ id: 'account-1', kind: 'debit', amountKopecks: '200000', asOfDate: '2026-01-01', confirmed: true, minimumBalanceKopecks: '0', reservedKopecks: '0' }],
      obligations: [{ id: 'future', accountId: 'account-1', name: 'Обязательный платёж', direction: 'payment', amountKopecks: '150000', schedule: { frequency: 'once', startDate: '2026-01-20' }, certainty: 'confirmed' }],
    }), scenario('100000', '2026-01-10'), CREATED_AT);
    expect(result.status).toBe('no');
    expect(result.reasons.some((reason) => reason.code === 'CASH_FLOW_DEFICIT')).toBe(true);
  });

  it('проверяет неснижаемый остаток', () => {
    const result = analyzeOwnFundsPurchase(snapshot({
      accounts: [{ id: 'account-1', kind: 'debit', amountKopecks: '200000', asOfDate: '2026-01-01', confirmed: true, minimumBalanceKopecks: '50000', reservedKopecks: '0' }],
    }), scenario('180000'), CREATED_AT);
    expect(result.status).toBe('no');
    expect(result.reasons[0]?.code).toBe('CASH_FLOW_DEFICIT');
  });

  it('находит максимальную сумму с точностью до копейки', () => {
    const result = analyzeOwnFundsPurchase(snapshot({
      accounts: [{ id: 'account-1', kind: 'debit', amountKopecks: '200000', asOfDate: '2026-01-01', confirmed: true, minimumBalanceKopecks: '50000', reservedKopecks: '0' }],
    }), scenario('200000'), CREATED_AT);
    expect(result.status).toBe('no');
    expect(result.alternatives[0]?.maximumAmountKopecks).toBe('150000');
  });

  it('предлагает дату и ежемесячное накопление', () => {
    const result = analyzeOwnFundsPurchase(snapshot({
      accounts: [{ id: 'account-1', kind: 'debit', amountKopecks: '0', asOfDate: '2026-01-01', confirmed: true, minimumBalanceKopecks: '0', reservedKopecks: '0' }],
      monthlyHistory: [history('2025-10', '100000', '50000'), history('2025-11', '100000', '50000'), history('2025-12', '100000', '50000')],
    }), scenario('150000'), CREATED_AT);
    const plan = result.alternatives.find((alternative) => alternative.kind === 'saving');
    expect(plan?.payments).toHaveLength(3);
    expect(plan?.payments[0]?.amountKopecks).toBe('75000');
    expect(plan?.payments.at(-1)?.date).toBe('2026-03-15');
  });

  it('не обещает накопление при неположительном потоке', () => {
    const result = analyzeOwnFundsPurchase(snapshot({
      accounts: [{ id: 'account-1', kind: 'debit', amountKopecks: '0', asOfDate: '2026-01-01', confirmed: true, minimumBalanceKopecks: '0', reservedKopecks: '0' }],
      monthlyHistory: [history('2025-10', '50000', '50000'), history('2025-11', '50000', '50000'), history('2025-12', '50000', '50000')],
    }), scenario('150000'), CREATED_AT);
    expect(result.status).toBe('no');
    expect(result.alternatives.some((plan) => plan.kind === 'saving')).toBe(false);
    expect(result.reasons.some((reason) => reason.code === 'NEGATIVE_FREE_CASH_FLOW')).toBe(true);
  });

  it('повторяет результат на одинаковых данных', () => {
    const input = snapshot();
    expect(analyzeOwnFundsPurchase(input, scenario('12000000'), CREATED_AT)).toEqual(analyzeOwnFundsPurchase(input, scenario('12000000'), CREATED_AT));
  });
});
