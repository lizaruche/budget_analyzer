import { describe, expect, it } from 'vitest';
import type { FinancialSnapshot, MonthlyHistory, PurchaseScenario } from '../../src/domain/contracts';
import { analyzeCreditCardPurchase } from '../../src/domain/credit';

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
    accounts: [{ id: 'cash', kind: 'debit', amountKopecks: '0', asOfDate: '2026-01-01', confirmed: true, minimumBalanceKopecks: '0', reservedKopecks: '0' }],
    obligations: [],
    monthlyHistory: [history('2025-10', '6500000', '2000000'), history('2025-11', '6500000', '2000000'), history('2025-12', '6500000', '2000000')],
    creditAccounts: [{ accountId: 'credit', limitKopecks: '20000000', debtKopecks: '200000', gracePeriodEnd: '2026-04-15', minimumPaymentKopecks: '1000000', feeKopecks: '0', confirmed: true }],
    ...overrides,
  };
}

function scenario(): PurchaseScenario {
  return { kind: 'purchase', id: 'phone', name: 'Телефон', amountKopecks: '12000000', purchaseDate: '2026-01-15', paymentMethods: ['credit-card'], creditAccountId: 'credit', allowLifestyleChanges: false };
}

describe('покупка кредитной картой', () => {
  it('строит погашение 120000 ₽ по 40000 ₽ три месяца', () => {
    const result = analyzeCreditCardPurchase(snapshot(), scenario(), CREATED_AT);
    expect(result.status).toBe('yes');
    const repayments = result.plan?.payments.filter((payment) => payment.purpose === 'credit-repayment' && payment.amountKopecks === '4000000');
    expect(repayments).toHaveLength(3);
  });

  it('учитывает минимальный платёж существующего долга', () => {
    const result = analyzeCreditCardPurchase(snapshot({
      monthlyHistory: [history('2025-10', '7000000', '2000000'), history('2025-11', '7000000', '2000000'), history('2025-12', '7000000', '2000000')],
    }), scenario(), CREATED_AT);
    expect(result.status).toBe('yes');
    expect(result.plan?.payments.some((payment) => payment.amountKopecks === '1000000')).toBe(true);
  });

  it('отклоняет покупку при недостаточном лимите', () => {
    const result = analyzeCreditCardPurchase(snapshot({ creditAccounts: [{ accountId: 'credit', limitKopecks: '1000000', debtKopecks: '0', gracePeriodEnd: '2026-04-15', minimumPaymentKopecks: '0', feeKopecks: '0', confirmed: true }] }), scenario(), CREATED_AT);
    expect(result.status).toBe('no');
    expect(result.reasons[0]?.code).toBe('CREDIT_LIMIT_EXCEEDED');
  });

  it('не принимает лимит без посильного графика погашения', () => {
    const result = analyzeCreditCardPurchase(snapshot({
      monthlyHistory: [history('2025-10', '3000000', '2000000'), history('2025-11', '3000000', '2000000'), history('2025-12', '3000000', '2000000')],
      creditAccounts: [{ accountId: 'credit', limitKopecks: '20000000', debtKopecks: '0', gracePeriodEnd: '2026-03-15', minimumPaymentKopecks: '0', feeKopecks: '0', confirmed: true }],
    }), scenario(), CREATED_AT);
    expect(result.status).toBe('no');
    expect(result.reasons[0]?.code).toBe('CREDIT_REPAYMENT_DEFICIT');
  });

  it('возвращает недостаточно данных при неизвестных процентах вне льготного периода', () => {
    const result = analyzeCreditCardPurchase(snapshot({ creditAccounts: [{ accountId: 'credit', limitKopecks: '20000000', debtKopecks: '0', gracePeriodEnd: '2026-02-15', minimumPaymentKopecks: '0', feeKopecks: '0', confirmed: true }] }), { ...scenario(), purchaseDate: '2026-03-01' }, CREATED_AT);
    expect(result.status).toBe('insufficient-data');
    expect(result.dataIssues).toContain('CREDIT_RATE_MISSING');
  });

  it('требует подтверждения условий кредита', () => {
    const result = analyzeCreditCardPurchase(snapshot({ creditAccounts: [{ accountId: 'credit', limitKopecks: '20000000', debtKopecks: '0', minimumPaymentKopecks: '0', feeKopecks: '0', confirmed: false }] }), scenario(), CREATED_AT);
    expect(result.status).toBe('insufficient-data');
    expect(result.dataIssues).toContain('CREDIT_TERMS_INCOMPLETE');
  });
});
