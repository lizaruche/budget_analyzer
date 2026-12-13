import type { AnalysisResult, ResultReason } from '../domain/contracts';
import { formatRubles, kopecks } from '../domain/money';

export interface FormattedResponse {
  status: 'Да' | 'Нет' | 'Недостаточно данных';
  summary: string;
  bullets: string[];
}

function money(value: string): string {
  return `${formatRubles(kopecks(value))} ₽`;
}

function reasonText(reason: ResultReason): string {
  const amount = reason.amountKopecks !== undefined ? ` ${money(reason.amountKopecks)}` : '';
  const date = reason.date ? ` на ${reason.date}` : '';
  return `${reason.text}${amount}${date}`;
}

export class ResponseService {
  format(result: AnalysisResult): FormattedResponse {
    const status = result.status === 'yes' ? 'Да' : result.status === 'no' ? 'Нет' : 'Недостаточно данных';
    let summary = 'Нужно уточнить данные для расчёта';
    if (result.scenario.kind === 'purchase') {
      const name = result.scenario.name;
      if (result.status === 'yes' && result.plan?.kind === 'own-funds') summary = `Можно купить «${name}» за ${money(result.scenario.amountKopecks)} собственными средствами`;
      if (result.status === 'yes' && result.plan?.kind === 'credit-card') {
        const repayments = result.plan.payments.filter((payment) => payment.purpose === 'credit-repayment');
        summary = `Можно оплатить «${name}» кредитной картой: ${repayments.length ? `${repayments.length} платежа по ${money(repayments[0]!.amountKopecks)}` : 'по рассчитанному графику'}`;
      }
      if (result.status === 'no') summary = `Покупка «${name}» за ${money(result.scenario.amountKopecks)} сейчас не проходит проверку`;
    } else {
      if (result.status === 'yes') summary = `Устойчивый ипотечный платёж — ${money(result.plan?.sustainablePaymentKopecks ?? '0')} в месяц`;
      if (result.status === 'no') summary = result.plan?.monthlyGapKopecks
        ? `Для целевого платежа не хватает ${money(result.plan.monthlyGapKopecks)} в месяц`
        : 'Устойчивый ипотечный платёж не найден';
    }
    const planBullets = result.plan?.payments.slice(0, 2).map((payment) => `${payment.date}: ${money(payment.amountKopecks)} — ${payment.purpose === 'credit-repayment' ? 'погашение кредита' : payment.purpose === 'saving' ? 'накопление' : payment.purpose === 'mortgage' ? 'ипотечный платёж' : 'покупка'}`) ?? [];
    const bullets = [...result.reasons.map(reasonText), ...planBullets].slice(0, 3);
    return { status, summary, bullets };
  }
}
