import { describe, expect, it } from 'vitest';
import { parseFinancialQuery } from '../../src/domain/queryParser';

describe('русскоязычный разбор запросов', () => {
  it('распознаёт покупку телефона за 120000', () => {
    const result = parseFinancialQuery('Могу ли я потратить 120000 на телефон?', '2026-12-13');
    expect(result).toEqual({
      kind: 'scenario',
      scenario: {
        kind: 'purchase',
        id: 'purchase-телефон-12000000',
        name: 'телефон',
        amountKopecks: '12000000',
        purchaseDate: '2026-12-13',
        paymentMethods: ['own-funds', 'credit-card'],
        allowLifestyleChanges: false,
      },
    });
  });

  it('разбирает сумму с пробелами и вопрос об ипотеке', () => {
    const purchase = parseFinancialQuery('Могу ли я купить телефон за 120 000?', '2026-12-13');
    expect(purchase.kind).toBe('scenario');
    if (purchase.kind === 'scenario' && purchase.scenario.kind === 'purchase') expect(purchase.scenario.amountKopecks).toBe('12000000');

    const mortgage = parseFinancialQuery('Какой платёж по ипотеке я потяну без изменения расходов?', '2026-12-13');
    expect(mortgage.kind).toBe('scenario');
    if (mortgage.kind === 'scenario' && mortgage.scenario.kind === 'mortgage') {
      expect(mortgage.scenario.targetPaymentKopecks).toBeUndefined();
      expect(mortgage.scenario.allowLifestyleChanges).toBe(false);
    }
  });

  it('запрашивает сумму при её отсутствии', () => {
    expect(parseFinancialQuery('Могу ли я купить телефон?', '2026-12-13').kind).toBe('clarification');
  });

  it('запрашивает намерение при неоднозначности', () => {
    expect(parseFinancialQuery('Что мне делать?', '2026-12-13').kind).toBe('clarification');
  });

  it('не обещает одобрение банком', () => {
    const result = parseFinancialQuery('Одобрят ли мне ипотеку?', '2026-12-13');
    expect(result.kind).toBe('unsupported');
    expect(result.kind === 'unsupported' && result.text).toContain('не решение банка');
  });
});
