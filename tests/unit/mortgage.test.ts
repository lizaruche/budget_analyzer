import { describe, expect, it } from 'vitest';
import type { FinancialSnapshot, MonthlyHistory, MortgageScenario } from '../../src/domain/contracts';
import { analyzeMortgage } from '../../src/domain/mortgage';

const CREATED_AT = '2026-01-01T00:00:00Z';

function history(month: string, income: string, expenses = '0', discretionary = '0'): MonthlyHistory {
  return { month, incomeKopecks: income, essentialExpensesKopecks: expenses, discretionaryExpensesKopecks: discretionary, obligationPaymentsKopecks: '0', reserveContributionsKopecks: '0' };
}

function snapshot(overrides: Partial<FinancialSnapshot> = {}): FinancialSnapshot {
  return {
    schemaVersion: '1.0.0',
    asOfDate: '2026-01-01',
    timeZone: 'Asia/Yekaterinburg',
    accountsComplete: true,
    accounts: [{ id: 'account-1', kind: 'debit', amountKopecks: '1000000', asOfDate: '2026-01-01', confirmed: true, minimumBalanceKopecks: '0', reservedKopecks: '0' }],
    obligations: [],
    monthlyHistory: [history('2025-10', '80000'), history('2025-11', '80000'), history('2025-12', '80000')],
    creditAccounts: [],
    ...overrides,
  };
}

function scenario(targetPaymentKopecks?: string, allowLifestyleChanges = false): MortgageScenario {
  return { kind: 'mortgage', id: 'mortgage-1', targetPaymentKopecks, allowLifestyleChanges };
}

describe('допустимый ипотечный платёж', () => {
  it('использует 25-й процентиль исторического свободного потока', () => {
    const result = analyzeMortgage(snapshot({ monthlyHistory: [history('2025-09', '100000'), history('2025-10', '80000'), history('2025-11', '120000'), history('2025-12', '80000')] }), scenario(), CREATED_AT);
    expect(result.status).toBe('yes');
    expect(result.plan?.sustainablePaymentKopecks).toBe('80000');
  });

  it('ограничивает платёж неблагоприятным прогнозным месяцем', () => {
    const result = analyzeMortgage(snapshot({ obligations: [{ id: 'future', accountId: 'account-1', name: 'Платёж', direction: 'payment', amountKopecks: '20000', schedule: { frequency: 'once', startDate: '2026-02-01' }, certainty: 'confirmed' }] }), scenario(), CREATED_AT);
    expect(result.plan?.sustainablePaymentKopecks).toBe('60000');
    expect(result.reasons[0]?.text).toContain('прогнозным месяцем');
  });

  it('учитывает окончание обязательства по датам', () => {
    const result = analyzeMortgage(snapshot({ obligations: [{ id: 'monthly', accountId: 'account-1', name: 'Кредит', direction: 'payment', amountKopecks: '20000', schedule: { frequency: 'monthly', startDate: '2026-01-01', endDate: '2026-02-01' }, certainty: 'confirmed' }] }), scenario(), CREATED_AT);
    expect(result.plan?.sustainablePaymentKopecks).toBe('60000');

    const ended = analyzeMortgage(snapshot({ obligations: [{ id: 'ended', accountId: 'account-1', name: 'Старый кредит', direction: 'payment', amountKopecks: '20000', schedule: { frequency: 'monthly', startDate: '2025-01-01', endDate: '2025-12-01' }, certainty: 'confirmed' }] }), scenario(), CREATED_AT);
    expect(ended.plan?.sustainablePaymentKopecks).toBe('80000');
  });

  it('показывает разрыв и не сокращает расходы без разрешения', () => {
    const result = analyzeMortgage(snapshot(), scenario('100000', false), CREATED_AT);
    expect(result.status).toBe('no');
    expect(result.plan?.monthlyGapKopecks).toBe('20000');
    expect(result.reasons.some((reason) => reason.code === 'LIFESTYLE_CHANGES_FORBIDDEN')).toBe(true);
    expect(result.alternatives.some((plan) => plan.payments.some((payment) => payment.purpose === 'saving'))).toBe(false);
  });

  it('предлагает измеримое сокращение дискреционных расходов с разрешения', () => {
    const result = analyzeMortgage(snapshot({ monthlyHistory: [history('2025-10', '80000', '0', '20000'), history('2025-11', '80000', '0', '20000'), history('2025-12', '80000', '0', '20000')] }), scenario('90000', true), CREATED_AT);
    expect(result.plan?.monthlyGapKopecks).toBe('30000');
    expect(result.alternatives.some((plan) => plan.payments.some((payment) => payment.purpose === 'saving' && payment.amountKopecks === '20000'))).toBe(true);
  });

  it('не предлагает платёж при неположительном потоке', () => {
    const result = analyzeMortgage(snapshot({ monthlyHistory: [history('2025-10', '50000', '50000'), history('2025-11', '50000', '50000'), history('2025-12', '50000', '50000')] }), scenario(), CREATED_AT);
    expect(result.status).toBe('no');
    expect(result.plan?.sustainablePaymentKopecks).toBe('0');
  });
});
