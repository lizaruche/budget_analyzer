import type { AnalysisResult, FinancialSnapshot, Scenario } from '../domain/contracts';
import { analyzeOwnFundsPurchase } from '../domain/affordability';
import { analyzeCreditCardPurchase } from '../domain/credit';
import { analyzeMortgage } from '../domain/mortgage';
import { plainDate } from '../domain/calendar';
import type { ModelRepository } from '../adapters/repository';
import { completeMonth, compareDates } from '../domain/calendar';
import type { MonthlyHistory } from '../domain/contracts';
import { DataQualityService } from './dataQuality';

export function evaluateScenario(snapshot: FinancialSnapshot, scenario: Scenario, createdAt = `${snapshot.asOfDate}T00:00:00Z`): AnalysisResult {
  if (scenario.kind === 'mortgage') return analyzeMortgage(snapshot, scenario, createdAt);
  const own = scenario.paymentMethods.includes('own-funds') ? analyzeOwnFundsPurchase(snapshot, scenario, createdAt) : undefined;
  if (own?.status === 'yes') return own;
  const credit = scenario.paymentMethods.includes('credit-card') ? analyzeCreditCardPurchase(snapshot, scenario, createdAt) : undefined;
  if (credit?.status === 'yes') return credit;
  const preferred = own ?? credit!;
  const other = own && credit ? credit : undefined;
  if (other) {
    preferred.reasons.push(...other.reasons);
    preferred.alternatives.push(...other.alternatives);
    preferred.metrics.push(...other.metrics);
    preferred.dataIssues.push(...other.dataIssues);
  }
  if ((own?.status === 'insufficient-data' || credit?.status === 'insufficient-data') && preferred.status !== 'no') preferred.status = 'insufficient-data';
  return preferred;
}

export function validateAnalysisTrace(result: AnalysisResult): void {
  for (const reason of result.reasons) {
    if ((reason.amountKopecks !== undefined || reason.date !== undefined) && reason.sourceIds.length === 0) {
      throw new Error(`MISSING_REASON_SOURCE:${reason.code}`);
    }
    if (reason.date) plainDate(reason.date);
  }
  const plans = [result.plan, ...result.alternatives].filter((plan) => plan !== undefined);
  for (const plan of plans) {
    for (const payment of plan.payments) {
      if (!payment.accountId) throw new Error('MISSING_PAYMENT_ACCOUNT');
      plainDate(payment.date);
    }
  }
  for (const metric of result.metrics) {
    if (metric.sourceIds.length === 0) throw new Error(`MISSING_METRIC_SOURCE:${metric.key}`);
  }
}

export class ScenarioService {
  constructor(
    private readonly repository: ModelRepository,
    private readonly evaluate: (snapshot: FinancialSnapshot, scenario: Scenario, createdAt: string) => AnalysisResult | Promise<AnalysisResult> = evaluateScenario,
    private readonly ids: () => string = crypto.randomUUID.bind(crypto),
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  get db() {
    return this.repository.db;
  }

  async buildSnapshot(asOfDate: string): Promise<FinancialSnapshot> {
    const [accounts, settings, obligations, reserveRules, creditAccounts, transactions] = await Promise.all([
      this.db.accounts.toArray(),
      this.db.settings.get('current'),
      this.db.obligations.toArray(),
      this.db.reserveRules.toArray(),
      this.db.creditTerms.toArray(),
      this.db.transactions.toArray(),
    ]);
    const months = await new DataQualityService(this.repository).completeMonths();
    const historyByMonth = new Map<string, MonthlyHistory>();
    for (const month of months) {
      historyByMonth.set(month, { month, incomeKopecks: '0', essentialExpensesKopecks: '0', discretionaryExpensesKopecks: '0', obligationPaymentsKopecks: '0', reserveContributionsKopecks: '0' });
    }
    for (const transaction of transactions) {
      const version = await this.db.transactionVersions.get(transaction.currentVersionId);
      if (!version) continue;
      const history = historyByMonth.get(completeMonth(version.bookedDate));
      if (!history) continue;
      const amount = BigInt(version.amountKopecks);
      if (transaction.classification.flow === 'income' && amount > 0n) history.incomeKopecks = (BigInt(history.incomeKopecks) + amount).toString();
      if (transaction.classification.flow === 'expense' && amount < 0n) {
        const key = transaction.classification.essential ? 'essentialExpensesKopecks' : 'discretionaryExpensesKopecks';
        history[key] = (BigInt(history[key]) - amount).toString();
      }
    }
    const timeZone = settings?.timeZone ?? 'Asia/Yekaterinburg';
    return {
      schemaVersion: '1.0.0',
      asOfDate,
      timeZone,
      accountsComplete: settings?.accountsComplete ?? false,
      accounts: await Promise.all(accounts.map(async (account) => {
        const snapshots = await this.db.balanceSnapshots.where('accountId').equals(account.id).toArray();
        snapshots.sort((left, right) => compareDates(right.asOfDate, left.asOfDate));
        const rules = reserveRules.filter((rule) => rule.accountId === account.id);
        return {
          id: account.id,
          kind: account.kind,
          amountKopecks: snapshots[0]?.amountKopecks ?? '0',
          asOfDate: snapshots[0]?.asOfDate ?? account.updatedAt.slice(0, 10),
          confirmed: account.confirmed && Boolean(snapshots[0]),
          minimumBalanceKopecks: rules.filter((rule) => rule.kind === 'minimum-balance').reduce((sum, rule) => sum + BigInt(rule.amountKopecks), 0n).toString(),
          reservedKopecks: rules.filter((rule) => rule.kind !== 'minimum-balance').reduce((sum, rule) => sum + BigInt(rule.amountKopecks), 0n).toString(),
        };
      })),
      obligations: obligations.map((obligation) => ({ ...obligation })),
      monthlyHistory: [...historyByMonth.values()],
      creditAccounts: creditAccounts.map((terms) => ({ accountId: terms.accountId, limitKopecks: terms.limitKopecks, debtKopecks: terms.debtKopecks, gracePeriodEnd: terms.gracePeriodEnd, minimumPaymentKopecks: terms.minimumPaymentKopecks, interestRateBasisPoints: terms.interestRateBasisPoints, feeKopecks: terms.feeKopecks, confirmed: Boolean(terms.confirmedAt) })),
    };
  }

  async analyze(scenario: Scenario, asOfDate = this.now().slice(0, 10)): Promise<AnalysisResult> {
    const snapshot = await this.buildSnapshot(asOfDate);
    const result = await this.evaluate(snapshot, scenario, this.now());
    validateAnalysisTrace(result);
    await this.db.analysisResults.add({ id: this.ids(), algorithmVersion: result.algorithmVersion, createdAt: result.createdAt, payload: result });
    return result;
  }

  async history(): Promise<AnalysisResult[]> {
    const records = await this.db.analysisResults.toArray();
    return records.sort((left, right) => right.createdAt.localeCompare(left.createdAt)).map((record) => record.payload as AnalysisResult);
  }
}
