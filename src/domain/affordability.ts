import type { AnalysisPlan, AnalysisResult, FinancialSnapshot, PurchaseScenario, SnapshotAccount } from './contracts';
import { addMonthsClamped, compareDates } from './calendar';
import { kopecks, splitMoney } from './money';
import { calculateBaseline, type Baseline } from './baseline';
import { projectCashFlows, type CashFlowProjection } from './projection';

const ALGORITHM_VERSION = 'affordability-1';

function purchaseEvent(scenario: PurchaseScenario, accountId: string, amountKopecks: string, date = scenario.purchaseDate) {
  return { id: scenario.id, accountId, name: scenario.name, direction: 'payment' as const, amountKopecks, date, certainty: 'confirmed' as const };
}

function evaluateAmount(snapshot: FinancialSnapshot, scenario: PurchaseScenario, account: SnapshotAccount, amountKopecks: string, date = scenario.purchaseDate): CashFlowProjection {
  const monthsToDate = (Number(date.slice(0, 4)) - Number(snapshot.asOfDate.slice(0, 4))) * 12
    + Number(date.slice(5, 7)) - Number(snapshot.asOfDate.slice(5, 7)) + 1;
  return projectCashFlows(snapshot, Math.max(24, monthsToDate), [purchaseEvent(scenario, account.id, amountKopecks, date)]);
}

function emptyResult(snapshot: FinancialSnapshot, scenario: PurchaseScenario, createdAt: string): AnalysisResult {
  const baseline = calculateBaseline(snapshot);
  return {
    schemaVersion: '1.0.0',
    algorithmVersion: ALGORITHM_VERSION,
    createdAt,
    status: 'insufficient-data',
    scenario,
    reasons: baseline.issues.map((code) => ({ code, text: code === 'ACCOUNTS_INCOMPLETE' ? 'Подтвердите полноту списка счетов' : code === 'INSUFFICIENT_HISTORY' ? 'Добавьте три полных месяца истории или подтвердите оценки' : 'Обновите и подтвердите остатки', sourceIds: [] })),
    alternatives: [],
    metrics: [],
    assumptions: baseline.assumptions,
    dataIssues: baseline.issues,
  };
}

function maximumAffordable(snapshot: FinancialSnapshot, scenario: PurchaseScenario, account: SnapshotAccount): string {
  let low = 0n;
  let high = BigInt(scenario.amountKopecks);
  while (low < high) {
    const middle = (low + high + 1n) / 2n;
    if (evaluateAmount(snapshot, scenario, account, middle.toString()).violations.length === 0) low = middle;
    else high = middle - 1n;
  }
  return low.toString();
}

function savingPlan(snapshot: FinancialSnapshot, scenario: PurchaseScenario, account: SnapshotAccount): AnalysisPlan | undefined {
  if (calculateBaseline(snapshot).historicalFreeCashFlow <= 0n) return undefined;
  for (let months = 1; months <= 60; months += 1) {
    const date = addMonthsClamped(scenario.purchaseDate, months);
    if (evaluateAmount(snapshot, scenario, account, scenario.amountKopecks, date).violations.length === 0) {
      const monthlyAmount = splitMoney(kopecks(scenario.amountKopecks), months)[0]!;
      const payments: AnalysisPlan['payments'] = Array.from({ length: months }, (_, index) => ({
        date: addMonthsClamped(snapshot.asOfDate, index + 1),
        amountKopecks: monthlyAmount.toString(),
        accountId: account.id,
        purpose: 'saving' as const,
      }));
      payments.push({ date, amountKopecks: scenario.amountKopecks, accountId: account.id, purpose: 'purchase' });
      return { kind: 'saving', payments };
    }
  }
  return undefined;
}

export function analyzeOwnFundsPurchase(snapshot: FinancialSnapshot, scenario: PurchaseScenario, createdAt: string): AnalysisResult {
  const baseline = calculateBaseline(snapshot);
  if (baseline.issues.length) return emptyResult(snapshot, scenario, createdAt);
  const accounts = snapshot.accounts.filter((account) => account.kind !== 'credit');
  if (!accounts.length) {
    const result = emptyResult(snapshot, scenario, createdAt);
    result.dataIssues = ['NO_OWN_FUNDS_ACCOUNTS'];
    result.reasons = [{ code: 'NO_OWN_FUNDS_ACCOUNTS', text: 'Добавьте счёт с собственными средствами', sourceIds: [] }];
    return result;
  }

  for (const account of accounts) {
    const projection = evaluateAmount(snapshot, scenario, account, scenario.amountKopecks);
    if (!projection.violations.length) {
      return {
        schemaVersion: '1.0.0',
        algorithmVersion: ALGORITHM_VERSION,
        createdAt,
        status: 'yes',
        scenario,
        reasons: [{ code: 'PURCHASE_AFFORDABLE', text: 'После покупки сохраняются обязательства, расходы и минимальные остатки', sourceIds: [account.id] }],
        plan: { kind: 'own-funds', payments: [{ date: scenario.purchaseDate, amountKopecks: scenario.amountKopecks, accountId: account.id, purpose: 'purchase' }] },
        alternatives: [],
        metrics: [
          { key: `balance:${account.id}`, valueKopecks: account.amountKopecks, sourceIds: [account.id] },
          { key: 'historicalFreeCashFlow', valueKopecks: baseline.historicalFreeCashFlow.toString(), sourceIds: snapshot.monthlyHistory.map((month) => month.month) },
        ],
        assumptions: baseline.assumptions,
        dataIssues: [],
      };
    }
  }

  const maximums = accounts.map((account) => ({ account, amount: maximumAffordable(snapshot, scenario, account) }));
  const bestMaximum = maximums.reduce((best, current) => BigInt(current.amount) > BigInt(best.amount) ? current : best);
  const firstProjection = evaluateAmount(snapshot, scenario, accounts[0]!, scenario.amountKopecks);
  const violation = firstProjection.violations[0];
  const saving = accounts.map((account) => savingPlan(snapshot, scenario, account)).find((plan) => plan);
  const alternatives: AnalysisPlan[] = [];
  if (BigInt(bestMaximum.amount) > 0n) {
    alternatives.push({ kind: 'own-funds', maximumAmountKopecks: bestMaximum.amount, payments: [{ date: scenario.purchaseDate, amountKopecks: bestMaximum.amount, accountId: bestMaximum.account.id, purpose: 'purchase' }] });
  }
  if (saving) alternatives.push(saving);
  const reasons: AnalysisResult['reasons'] = violation
    ? [{ code: 'CASH_FLOW_DEFICIT', text: 'После покупки прогноз показывает дефицит', amountKopecks: violation.deficitKopecks, date: violation.date, sourceIds: [violation.accountId] }]
    : [{ code: 'PURCHASE_NOT_AFFORDABLE', text: 'Допустимого плана оплаты собственными средствами нет', sourceIds: [] }];
  if (!saving && baseline.historicalFreeCashFlow <= 0n) {
    reasons.push({ code: 'NEGATIVE_FREE_CASH_FLOW', text: 'Свободный денежный поток не позволяет накопить без изменений', amountKopecks: baseline.historicalFreeCashFlow.toString(), sourceIds: snapshot.monthlyHistory.map((month) => month.month) });
  }
  return {
    schemaVersion: '1.0.0',
    algorithmVersion: ALGORITHM_VERSION,
    createdAt,
    status: 'no',
    scenario,
    reasons,
    alternatives,
    metrics: [
      ...accounts.map((account) => ({ key: `balance:${account.id}`, valueKopecks: account.amountKopecks, sourceIds: [account.id] })),
      { key: `maximumAffordable:${bestMaximum.account.id}`, valueKopecks: bestMaximum.amount, sourceIds: [bestMaximum.account.id] },
      { key: 'historicalFreeCashFlow', valueKopecks: baseline.historicalFreeCashFlow.toString(), sourceIds: snapshot.monthlyHistory.map((month) => month.month) },
    ],
    assumptions: baseline.assumptions,
    dataIssues: [],
  };
}
