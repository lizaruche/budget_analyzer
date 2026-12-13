import type { AnalysisPlan, AnalysisResult, FinancialSnapshot, PurchaseScenario, SnapshotAccount } from './contracts';
import { addMonthsClamped, compareDates } from './calendar';
import { kopecks, splitMoney } from './money';
import { calculateBaseline } from './baseline';
import { projectCashFlows, type CashFlowProjection } from './projection';
import type { CashFlowEvent } from './models';

const ALGORITHM_VERSION = 'affordability-1';

function baseResult(snapshot: FinancialSnapshot, scenario: PurchaseScenario, createdAt: string): AnalysisResult {
  const baseline = calculateBaseline(snapshot);
  return {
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
}

function repaymentEvent(scenario: PurchaseScenario, accountId: string, amountKopecks: string, date: string, suffix: string): CashFlowEvent {
  return { id: `${scenario.id}-${suffix}-${date}`, accountId, name: scenario.name, direction: 'payment', amountKopecks, date, certainty: 'confirmed' };
}

function project(snapshot: FinancialSnapshot, scenario: PurchaseScenario, account: SnapshotAccount, payments: CashFlowEvent[]): CashFlowProjection {
  const lastDate = payments.at(-1)?.date ?? scenario.purchaseDate;
  const months = (Number(lastDate.slice(0, 4)) - Number(snapshot.asOfDate.slice(0, 4))) * 12
    + Number(lastDate.slice(5, 7)) - Number(snapshot.asOfDate.slice(5, 7)) + 1;
  return projectCashFlows(snapshot, Math.max(24, months), payments);
}

export function analyzeCreditCardPurchase(snapshot: FinancialSnapshot, scenario: PurchaseScenario, createdAt: string): AnalysisResult {
  const result = baseResult(snapshot, scenario, createdAt);
  const baseline = calculateBaseline(snapshot);
  if (baseline.issues.length) {
    result.dataIssues = baseline.issues;
    result.reasons = baseline.issues.map((code) => ({ code, text: 'Для расчёта кредитной покупки нужно устранить пробелы данных', sourceIds: [] }));
    return result;
  }
  const credit = snapshot.creditAccounts.find((account) => account.accountId === scenario.creditAccountId);
  if (!credit || !credit.confirmed || !credit.gracePeriodEnd) {
    result.dataIssues = ['CREDIT_TERMS_INCOMPLETE'];
    result.reasons = [{ code: 'CREDIT_TERMS_INCOMPLETE', text: 'Подтвердите условия и конец льготного периода кредитной карты', sourceIds: scenario.creditAccountId ? [scenario.creditAccountId] : [] }];
    return result;
  }
  const available = BigInt(credit.limitKopecks) - BigInt(credit.debtKopecks);
  const amount = BigInt(scenario.amountKopecks);
  if (amount > available) {
    result.status = 'no';
    result.reasons = [{ code: 'CREDIT_LIMIT_EXCEEDED', text: 'Свободного кредитного лимита недостаточно', amountKopecks: (amount - available).toString(), sourceIds: [credit.accountId] }];
    result.metrics = [{ key: 'creditAvailable', valueKopecks: available.toString(), sourceIds: [credit.accountId] }];
    return result;
  }
  if (compareDates(scenario.purchaseDate, credit.gracePeriodEnd) > 0 && !credit.interestRateBasisPoints) {
    result.dataIssues = ['CREDIT_RATE_MISSING'];
    result.reasons = [{ code: 'CREDIT_RATE_MISSING', text: 'Покупка после льготного периода требует точных правил начисления процентов', sourceIds: [credit.accountId] }];
    return result;
  }
  const cashAccounts = snapshot.accounts.filter((account) => account.kind !== 'credit');
  if (!cashAccounts.length) {
    result.dataIssues = ['NO_REPAYMENT_ACCOUNT'];
    result.reasons = [{ code: 'NO_REPAYMENT_ACCOUNT', text: 'Добавьте счёт, с которого будет погашаться кредит', sourceIds: [] }];
    return result;
  }

  const schedules: Array<{ months: number; events: CashFlowEvent[]; plan: AnalysisPlan }> = [];
  for (let months = 1; months <= 24; months += 1) {
    const lastDate = addMonthsClamped(scenario.purchaseDate, months);
    if (compareDates(lastDate, credit.gracePeriodEnd) > 0) break;
    const parts = splitMoney(kopecks(scenario.amountKopecks), months);
    const payments = parts.map((part, index) => repaymentEvent(scenario, credit.accountId, part.toString(), addMonthsClamped(scenario.purchaseDate, index + 1), 'new'));
    if (BigInt(credit.debtKopecks) > 0n && BigInt(credit.minimumPaymentKopecks) > 0n) {
      for (let index = 1; index <= 24; index += 1) {
        const date = addMonthsClamped(scenario.purchaseDate, index);
        if (compareDates(date, credit.gracePeriodEnd) > 0) break;
        payments.push(repaymentEvent(scenario, credit.accountId, credit.minimumPaymentKopecks, date, 'existing'));
      }
    }
    const plan: AnalysisPlan = {
      kind: 'credit-card',
      payments: [
        { date: scenario.purchaseDate, amountKopecks: scenario.amountKopecks, accountId: credit.accountId, purpose: 'purchase' },
        ...payments.map((event) => ({ date: event.date, amountKopecks: event.amountKopecks, accountId: event.accountId, purpose: 'credit-repayment' as const })),
      ],
    };
    schedules.push({ months, events: payments, plan });
  }

  for (const cashAccount of cashAccounts) {
    for (const schedule of schedules) {
      const events = schedule.events.map((event) => ({ ...event, accountId: cashAccount.id }));
      const projection = project(snapshot, scenario, cashAccount, events);
      if (!projection.violations.length) {
        result.status = 'yes';
        result.reasons = [{ code: 'CREDIT_PLAN_AFFORDABLE', text: `Погашение возможно за ${schedule.months} мес. с сохранением обязательств и уровня жизни`, sourceIds: [credit.accountId, cashAccount.id] }];
        result.plan = {
          ...schedule.plan,
          payments: schedule.plan.payments.map((payment) => payment.purpose === 'credit-repayment' ? { ...payment, accountId: cashAccount.id } : payment),
        };
        result.metrics = [
          { key: 'creditAvailable', valueKopecks: available.toString(), sourceIds: [credit.accountId] },
          { key: 'historicalFreeCashFlow', valueKopecks: baseline.historicalFreeCashFlow.toString(), sourceIds: snapshot.monthlyHistory.map((month) => month.month) },
        ];
        return result;
      }
    }
  }

  const firstSchedule = schedules[0];
  const projection = firstSchedule ? project(snapshot, scenario, cashAccounts[0]!, firstSchedule.events.map((event) => ({ ...event, accountId: cashAccounts[0]!.id }))) : undefined;
  const violation = projection?.violations[0];
  result.status = 'no';
  result.reasons = [{ code: 'CREDIT_REPAYMENT_DEFICIT', text: 'Лимит доступен, но денежного потока для своевременного погашения недостаточно', amountKopecks: violation?.deficitKopecks, date: violation?.date, sourceIds: [credit.accountId, cashAccounts[0]!.id] }];
  result.metrics = [{ key: 'creditAvailable', valueKopecks: available.toString(), sourceIds: [credit.accountId] }];
  return result;
}
