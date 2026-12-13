import type { MortgageScenario, PurchaseScenario, Scenario } from './contracts';
import { parseRubles, serializeMoney } from './money';

export type QueryParseResult =
  | { kind: 'scenario'; scenario: Scenario }
  | { kind: 'clarification'; text: string }
  | { kind: 'unsupported'; text: string };

function amount(text: string): string | undefined {
  const match = text.match(/(\d[\d\s\u00a0]*(?:[.,]\d+)?)/);
  if (!match?.[1]) return undefined;
  try {
    return serializeMoney(parseRubles(match[1]));
  } catch {
    return undefined;
  }
}

function purchaseName(text: string): string {
  const afterOn = text.match(/(?:^|\s)на\s+([a-zA-Zа-яА-ЯёЁ-]+)/i);
  if (afterOn?.[1]) return afterOn[1].toLocaleLowerCase('ru');
  const afterBuy = text.match(/купить\s+([a-zA-Zа-яА-ЯёЁ-]+)/i);
  return afterBuy?.[1]?.toLocaleLowerCase('ru') ?? 'покупка';
}

export function parseFinancialQuery(input: string, today: string): QueryParseResult {
  const text = input.trim().toLocaleLowerCase('ru');
  if (!text) return { kind: 'clarification', text: 'Опишите покупку или ипотечный платёж' };
  if (/одобр|вероятность.*банк|решение банка/.test(text)) {
    return { kind: 'unsupported', text: 'Я оцениваю только личную доступность платежа, а не решение банка' };
  }
  if (/инвестиц|акци|криптовалют|вклад выгодн/.test(text)) {
    return { kind: 'unsupported', text: 'Инвестиционные рекомендации не входят в текущие сценарии' };
  }

  const mortgage = /ипотек|ежемесячный плат[её]ж.*потян|какой плат[её]ж.*потян/.test(text);
  if (mortgage) {
    const scenario: MortgageScenario = {
      kind: 'mortgage',
      id: `mortgage-${today}`,
      targetPaymentKopecks: amount(text),
      allowLifestyleChanges: !/без изменения|без снижения|не меняя/.test(text),
    };
    return { kind: 'scenario', scenario };
  }

  const purchase = /покуп|потрат|купить|стоит|могу ли я.*на /.test(text);
  if (purchase) {
    const value = amount(text);
    if (!value || BigInt(value) <= 0n) return { kind: 'clarification', text: 'Укажите положительную сумму покупки' };
    const scenario: PurchaseScenario = {
      kind: 'purchase',
      id: `purchase-${purchaseName(text)}-${value}`,
      name: purchaseName(text),
      amountKopecks: value,
      purchaseDate: today,
      paymentMethods: ['own-funds', 'credit-card'],
      allowLifestyleChanges: false,
    };
    return { kind: 'scenario', scenario };
  }

  return { kind: 'clarification', text: 'Уточните, что нужно рассчитать: покупку с суммой или ипотечный платёж' };
}
