import type { FinancialSnapshot } from './contracts';
import { daysBetween } from './calendar';
import { kopecks, percentile, ZERO_KOPECKS, type Kopecks } from './money';

export interface Baseline {
  monthlyIncome: Kopecks;
  monthlyLifestyleExpenses: Kopecks;
  monthlyReserveContributions: Kopecks;
  historicalFreeCashFlow: Kopecks;
  issues: string[];
  assumptions: Array<{ id: string; text: string; sourceIds: string[] }>;
}

function values(snapshot: FinancialSnapshot, select: (month: FinancialSnapshot['monthlyHistory'][number]) => string): Kopecks[] {
  return snapshot.monthlyHistory.map((month) => kopecks(select(month)));
}

export function calculateBaseline(snapshot: FinancialSnapshot): Baseline {
  const issues: string[] = [];
  const assumptions: Baseline['assumptions'] = [];
  if (!snapshot.accountsComplete) issues.push('ACCOUNTS_INCOMPLETE');
  if (snapshot.monthlyHistory.length < 3) issues.push('INSUFFICIENT_HISTORY');
  if (snapshot.accounts.some((account) => !account.confirmed || daysBetween(account.asOfDate, snapshot.asOfDate) > 45)) issues.push('STALE_BALANCES');
  if (snapshot.obligations.some((obligation) => obligation.certainty === 'assumed')) {
    assumptions.push({ id: 'ASSUMED_CASH_FLOWS', text: 'Прогноз включает принятые пользователем ожидаемые потоки', sourceIds: snapshot.obligations.filter((item) => item.certainty === 'assumed').map((item) => item.id) });
  }
  if (snapshot.monthlyHistory.length) {
    assumptions.push({ id: 'CONSERVATIVE_BASELINE', text: 'Доход — 25-й процентиль, расходы и резервы — 75-й процентиль полных месяцев', sourceIds: snapshot.monthlyHistory.map((month) => month.month) });
    assumptions.push({ id: 'FLEXIBLE_EXPENSES_DAILY', text: 'При отсутствии календарного профиля гибкие расходы распределены равномерно по дням месяца', sourceIds: [] });
  }

  const incomes = values(snapshot, (month) => month.incomeKopecks);
  const essential = values(snapshot, (month) => month.essentialExpensesKopecks);
  const discretionary = values(snapshot, (month) => month.discretionaryExpensesKopecks);
  const obligations = values(snapshot, (month) => month.obligationPaymentsKopecks);
  const reserves = values(snapshot, (month) => month.reserveContributionsKopecks);
  const freeHistory = snapshot.monthlyHistory.map((month, index) => kopecks(incomes[index]! - essential[index]! - discretionary[index]! - obligations[index]! - reserves[index]!));
  return {
    monthlyIncome: incomes.length ? percentile(incomes, 25n) : ZERO_KOPECKS,
    monthlyLifestyleExpenses: essential.length && discretionary.length ? kopecks(percentile(essential, 75n) + percentile(discretionary, 75n)) : ZERO_KOPECKS,
    monthlyReserveContributions: reserves.length ? percentile(reserves, 75n) : ZERO_KOPECKS,
    historicalFreeCashFlow: freeHistory.length ? percentile(freeHistory, 25n) : ZERO_KOPECKS,
    issues,
    assumptions,
  };
}
