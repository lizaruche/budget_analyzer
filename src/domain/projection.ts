import type { FinancialSnapshot } from './contracts';
import type { CashFlowEvent } from './models';
import { addDays, addMonthsClamped, compareDates, completeMonth, daysBetween, monthEnd, monthStart, scheduleDates } from './calendar';
import { kopecks, splitMoney } from './money';
import { calculateBaseline } from './baseline';

export interface ProjectionEvent {
  id: string;
  amountKopecks: string;
  kind: 'income' | 'lifestyle' | 'obligation' | 'annual-reserve' | 'baseline-reserve';
}

export interface DailyProjection {
  date: string;
  accountId: string;
  balanceKopecks: string;
  availableKopecks: string;
  minimumBalanceKopecks: string;
  events: ProjectionEvent[];
}

export interface CashFlowProjection {
  days: DailyProjection[];
  violations: Array<{ date: string; accountId: string; deficitKopecks: string }>;
  baseline: ReturnType<typeof calculateBaseline>;
  horizonEnd: string;
}

export function projectCashFlows(snapshot: FinancialSnapshot, horizonMonths = 24, additionalEvents: CashFlowEvent[] = []): CashFlowProjection {
  const baseline = calculateBaseline(snapshot);
  const horizonEnd = addMonthsClamped(snapshot.asOfDate, horizonMonths);
  if (additionalEvents.some((event) => compareDates(event.date, horizonEnd) > 0)) throw new Error('SCENARIO_DATE_OUT_OF_HORIZON');
  const baselineAccount = snapshot.accounts.find((account) => account.kind !== 'credit');
  const monthlyDates = new Set(scheduleDates({ frequency: 'monthly', startDate: snapshot.asOfDate }, snapshot.asOfDate, horizonEnd));
  const obligationDates = new Map(snapshot.obligations.map((obligation) => [obligation.id, scheduleDates(obligation.schedule, snapshot.asOfDate, horizonEnd)]));
  const days: DailyProjection[] = [];
  const violations: CashFlowProjection['violations'] = [];

  for (const account of snapshot.accounts) {
    let balance = BigInt(account.amountKopecks);
    let baselineReserved = 0n;
    const annualAccrued = new Map<string, bigint>();
    for (let date = snapshot.asOfDate, index = 0; compareDates(date, horizonEnd) <= 0 && index < 2_300; date = addDays(date, 1), index += 1) {
      const events: ProjectionEvent[] = [];
      if (baselineAccount?.id === account.id) {
        if (monthlyDates.has(date)) {
          balance += BigInt(baseline.monthlyIncome);
          baselineReserved += BigInt(baseline.monthlyReserveContributions);
          if (baseline.monthlyReserveContributions > 0n) events.push({ id: 'baseline-reserve', amountKopecks: baseline.monthlyReserveContributions.toString(), kind: 'baseline-reserve' });
          if (baseline.monthlyIncome > 0n) events.push({ id: 'baseline-income', amountKopecks: baseline.monthlyIncome.toString(), kind: 'income' });
        }
        const month = completeMonth(date);
        const monthDays = daysBetween(monthStart(month), addDays(monthEnd(month), 1));
        const daily = splitMoney(baseline.monthlyLifestyleExpenses, monthDays)[Number(date.slice(8, 10)) - 1]!;
        balance -= BigInt(daily);
        if (daily > 0n) events.push({ id: 'baseline-lifestyle', amountKopecks: daily.toString(), kind: 'lifestyle' });
      }

      for (const obligation of snapshot.obligations.filter((item) => item.accountId === account.id)) {
        const dueDates = obligationDates.get(obligation.id) ?? [];
        if (dueDates.includes(date)) {
          const amount = BigInt(obligation.amountKopecks);
          balance += obligation.direction === 'income' ? amount : -amount;
          events.push({ id: obligation.id, amountKopecks: obligation.amountKopecks, kind: obligation.direction === 'income' ? 'income' : 'obligation' });
          if (obligation.schedule.frequency === 'yearly') annualAccrued.set(obligation.id, 0n);
        }
        if (obligation.schedule.frequency === 'yearly' && obligation.direction === 'payment' && monthlyDates.has(date) && compareDates(date, obligation.schedule.startDate) < 0) {
          const nextPayment = dueDates.find((dueDate) => compareDates(dueDate, date) >= 0);
          if (nextPayment && compareDates(date, nextPayment) < 0) {
            const monthsBefore = (Number(nextPayment.slice(0, 4)) * 12 + Number(nextPayment.slice(5, 7)))
              - (Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)));
            const partIndex = Math.max(0, Math.min(11, 12 - monthsBefore));
            const accrual = splitMoney(kopecks(obligation.amountKopecks), 12)[partIndex]!;
            annualAccrued.set(obligation.id, (annualAccrued.get(obligation.id) ?? 0n) + BigInt(accrual));
            events.push({ id: `annual-reserve-${obligation.id}`, amountKopecks: accrual.toString(), kind: 'annual-reserve' });
          }
        }
      }

      for (const event of additionalEvents.filter((item) => item.accountId === account.id && item.date === date)) {
        const amount = BigInt(event.amountKopecks);
        balance += event.direction === 'income' ? amount : -amount;
        events.push({ id: event.id, amountKopecks: event.amountKopecks, kind: event.direction === 'income' ? 'income' : 'obligation' });
      }

      const reserved = baselineReserved + [...annualAccrued.values()].reduce((sum, value) => sum + value, 0n);
      const available = balance - BigInt(account.reservedKopecks) - reserved;
      days.push({ date, accountId: account.id, balanceKopecks: balance.toString(), availableKopecks: available.toString(), minimumBalanceKopecks: account.minimumBalanceKopecks, events });
      if (available < BigInt(account.minimumBalanceKopecks)) {
        violations.push({ date, accountId: account.id, deficitKopecks: (BigInt(account.minimumBalanceKopecks) - available).toString() });
      }
    }
  }
  return { days, violations, baseline, horizonEnd };
}
