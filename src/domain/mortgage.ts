import type { AnalysisPlan, AnalysisResult, FinancialSnapshot, MortgageScenario } from './contracts';
import { addMonthsClamped, scheduleDates } from './calendar';
import { kopecks, multiplyRational, percentile } from './money';
import { calculateBaseline } from './baseline';

const ALGORITHM_VERSION = 'affordability-1';

function forecastMonthlyFlows(snapshot: FinancialSnapshot): Array<{ month: string; value: bigint }> {
  const baseline = calculateBaseline(snapshot);
  const base = BigInt(baseline.monthlyIncome) - BigInt(baseline.monthlyLifestyleExpenses) - BigInt(baseline.monthlyReserveContributions);
  return Array.from({ length: 12 }, (_, index) => {
    const date = addMonthsClamped(snapshot.asOfDate, index + 1);
    let value = base;
    for (const obligation of snapshot.obligations) {
      const direction = obligation.direction === 'income' ? 1n : -1n;
      if (obligation.schedule.frequency === 'yearly' && obligation.direction === 'payment') {
        const active = !obligation.schedule.endDate || date <= obligation.schedule.endDate;
        if (active) value -= BigInt(multiplyRational(kopecks(obligation.amountKopecks), 1n, 12n));
      } else if (scheduleDates(obligation.schedule, date, date).includes(date)) {
        value += direction * BigInt(obligation.amountKopecks);
      }
    }
    return { month: date, value };
  });
}

export function analyzeMortgage(snapshot: FinancialSnapshot, scenario: MortgageScenario, createdAt: string): AnalysisResult {
  const baseline = calculateBaseline(snapshot);
  const baseResult: AnalysisResult = {
    schemaVersion: '1.0.0',
    algorithmVersion: ALGORITHM_VERSION,
    createdAt,
    status: 'insufficient-data',
    scenario,
    reasons: [],
    alternatives: [],
    metrics: [],
    assumptions: baseline.assumptions,
    dataIssues: [],
  };
  if (baseline.issues.length) {
    baseResult.dataIssues = baseline.issues;
    baseResult.reasons = baseline.issues.map((code) => ({ code, text: 'Для ипотечного расчёта нужны полные счета и подтверждённая история', sourceIds: [] }));
    return baseResult;
  }

  const flows = forecastMonthlyFlows(snapshot);
  const forecastMinimum = flows.reduce((minimum, flow) => flow.value < minimum ? flow.value : minimum, flows[0]?.value ?? 0n);
  const historical = BigInt(baseline.historicalFreeCashFlow);
  const capacity = historical < 0n || forecastMinimum < 0n ? 0n : historical < forecastMinimum ? historical : forecastMinimum;
  const accountId = snapshot.accounts.find((account) => account.kind !== 'credit')?.id ?? '';
  const sustainablePayment = capacity.toString();
  const metrics = [
    { key: 'historicalFreeCashFlow', valueKopecks: historical.toString(), sourceIds: snapshot.monthlyHistory.map((month) => month.month) },
    { key: 'forecastMinimumFreeCashFlow', valueKopecks: forecastMinimum.toString(), sourceIds: flows.map((flow) => flow.month) },
    { key: 'sustainablePayment', valueKopecks: sustainablePayment, sourceIds: flows.map((flow) => flow.month) },
  ];
  const plan: AnalysisPlan = {
    kind: 'mortgage',
    sustainablePaymentKopecks: sustainablePayment,
    payments: capacity > 0n ? [{ date: addMonthsClamped(snapshot.asOfDate, 1), amountKopecks: sustainablePayment, accountId, purpose: 'mortgage' }] : [],
  };
  const target = scenario.targetPaymentKopecks ? BigInt(scenario.targetPaymentKopecks) : undefined;
  const gap = target !== undefined && target > capacity ? target - capacity : 0n;
  if (gap > 0n) plan.monthlyGapKopecks = gap.toString();

  if (capacity === 0n || (target !== undefined && target <= capacity) || target === undefined) {
    baseResult.status = capacity > 0n ? 'yes' : 'no';
    baseResult.reasons = [{
      code: capacity > 0n ? 'SUSTAINABLE_PAYMENT' : 'NO_SUSTAINABLE_PAYMENT',
      text: capacity > 0n ? (historical <= forecastMinimum ? 'Платёж ограничен консервативной исторической базой' : 'Платёж ограничен неблагоприятным прогнозным месяцем') : 'После расходов и обязательств нет устойчивого свободного потока',
      amountKopecks: sustainablePayment,
      sourceIds: snapshot.monthlyHistory.map((month) => month.month),
    }];
  } else {
    baseResult.status = 'no';
    baseResult.reasons = [{ code: 'MORTGAGE_PAYMENT_GAP', text: 'Целевой платёж превышает устойчивый максимум', amountKopecks: gap.toString(), sourceIds: [...snapshot.monthlyHistory.map((month) => month.month), ...flows.map((flow) => flow.month)] }];
  }
  baseResult.plan = plan;
  baseResult.metrics = metrics;

  if (gap > 0n) {
    const alternatives: AnalysisPlan[] = [{ kind: 'mortgage', monthlyGapKopecks: gap.toString(), payments: [{ date: addMonthsClamped(snapshot.asOfDate, 1), amountKopecks: gap.toString(), accountId, purpose: 'mortgage' }] }];
    if (scenario.allowLifestyleChanges) {
      const discretionary = snapshot.monthlyHistory.map((month) => kopecks(month.discretionaryExpensesKopecks));
      const availableReduction = discretionary.length ? percentile(discretionary, 75n) : 0n;
      const reduction = gap < availableReduction ? gap : availableReduction;
      if (reduction > 0n) {
        alternatives.push({ kind: 'mortgage', monthlyGapKopecks: (gap - reduction).toString(), payments: [{ date: addMonthsClamped(snapshot.asOfDate, 1), amountKopecks: reduction.toString(), accountId, purpose: 'saving' }] });
      } else {
        baseResult.reasons.push({ code: 'NO_DISCRETIONARY_REDUCTION', text: 'Дискреционных расходов для закрытия разрыва недостаточно', sourceIds: [] });
      }
    } else {
      baseResult.reasons.push({ code: 'LIFESTYLE_CHANGES_FORBIDDEN', text: 'Сокращение текущих расходов не используется в базовом сценарии', sourceIds: [] });
    }
    baseResult.alternatives = alternatives;
  }
  return baseResult;
}
