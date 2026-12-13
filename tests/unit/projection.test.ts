import { describe, expect, it } from 'vitest';
import type { FinancialSnapshot, MonthlyHistory } from '../../src/domain/contracts';
import { calculateBaseline } from '../../src/domain/baseline';
import { projectCashFlows } from '../../src/domain/projection';

function history(income: string, expenses: string): MonthlyHistory {
  return { month: '2026-01', incomeKopecks: income, essentialExpensesKopecks: expenses, discretionaryExpensesKopecks: '0', obligationPaymentsKopecks: '0', reserveContributionsKopecks: '0' };
}

function snapshot(overrides: Partial<FinancialSnapshot> = {}): FinancialSnapshot {
  return {
    schemaVersion: '1.0.0',
    asOfDate: '2026-01-01',
    timeZone: 'Asia/Yekaterinburg',
    accountsComplete: true,
    accounts: [{ id: 'account-1', kind: 'debit', amountKopecks: '1000000', asOfDate: '2026-01-01', confirmed: true, minimumBalanceKopecks: '0', reservedKopecks: '0' }],
    obligations: [],
    monthlyHistory: [],
    creditAccounts: [],
    ...overrides,
  };
}

describe('базовая модель', () => {
  it('использует консервативные процентили и раскрывает допущения', () => {
    const baseline = calculateBaseline(snapshot({ monthlyHistory: [history('100000', '30000'), history('120000', '40000'), history('80000', '50000')] }));
    expect(baseline.monthlyIncome.toString()).toBe('80000');
    expect(baseline.monthlyLifestyleExpenses.toString()).toBe('50000');
    expect(baseline.assumptions.map((item) => item.id)).toContain('CONSERVATIVE_BASELINE');
  });

  it('отмечает нехватку истории и неполные счета', () => {
    const baseline = calculateBaseline(snapshot({ accountsComplete: false }));
    expect(baseline.issues).toEqual(expect.arrayContaining(['ACCOUNTS_INCOMPLETE', 'INSUFFICIENT_HISTORY']));
  });
});

describe('ежедневный прогноз', () => {
  it('находит дефицит перед обязательным платежом и не учитывает далёкий возврат', () => {
    const result = projectCashFlows(snapshot({
      accounts: [{ id: 'account-1', kind: 'debit', amountKopecks: '100000', asOfDate: '2026-01-01', confirmed: true, minimumBalanceKopecks: '50000', reservedKopecks: '0' }],
      obligations: [
        { id: 'payment', accountId: 'account-1', name: 'Платёж', direction: 'payment', amountKopecks: '60000', schedule: { frequency: 'once', startDate: '2026-01-15' }, certainty: 'confirmed' },
        { id: 'return', accountId: 'account-1', name: 'Возврат', direction: 'income', amountKopecks: '1000000', schedule: { frequency: 'once', startDate: '2028-01-15' }, certainty: 'confirmed' },
      ],
    }));
    expect(result.violations.some((item) => item.date === '2026-01-15')).toBe(true);
    expect(result.days.some((day) => day.events.some((event) => event.id === 'return'))).toBe(false);
  });

  it('резервирует годовой платёж ежемесячно без двойного списания', () => {
    const result = projectCashFlows(snapshot({
      accounts: [{ id: 'account-1', kind: 'debit', amountKopecks: '1200000', asOfDate: '2026-01-01', confirmed: true, minimumBalanceKopecks: '0', reservedKopecks: '0' }],
      obligations: [{ id: 'annual', accountId: 'account-1', name: 'Годовой взнос', direction: 'payment', amountKopecks: '120000', schedule: { frequency: 'yearly', startDate: '2027-01-01' }, certainty: 'confirmed' }],
    }), 12);
    expect(result.days.find((day) => day.date === '2026-02-01')?.availableKopecks).toBe('1180000');
    expect(result.days.find((day) => day.date === '2026-12-01')?.availableKopecks).toBe('1080000');
    expect(result.days.find((day) => day.date === '2027-01-01')?.balanceKopecks).toBe('1080000');
    expect(result.days.find((day) => day.date === '2027-01-01')?.availableKopecks).toBe('1080000');
  });

  it('распределяет базовые гибкие расходы по дням месяца', () => {
    const months = ['2026-01', '2026-02', '2026-03'].map((month) => ({ ...history('100000', '30000'), month }));
    const result = projectCashFlows(snapshot({ monthlyHistory: months }), 1);
    const januaryExpenses = result.days.filter((day) => day.date.startsWith('2026-01')).flatMap((day) => day.events).filter((event) => event.id === 'baseline-lifestyle');
    expect(januaryExpenses.reduce((sum, event) => sum + BigInt(event.amountKopecks), 0n).toString()).toBe('30000');
    expect(januaryExpenses).toHaveLength(31);
  });
});
