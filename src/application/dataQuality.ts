import type { ModelRepository } from '../adapters/repository';
import { completeMonth, compareDates, daysBetween, monthEnd, monthStart } from '../domain/calendar';
import type { Assumption } from '../domain/models';
import { ClassificationService } from './classification';

export interface DataIssue {
  code: 'ACCOUNTS_INCOMPLETE' | 'INSUFFICIENT_HISTORY' | 'UNMATCHED_TRANSFERS' | 'STALE_BALANCES' | 'CREDIT_TERMS_INCOMPLETE';
  text: string;
  sourceIds: string[];
}

export interface ExpenseBasis {
  averageKopecks: string;
  source: 'statement' | 'manual';
  completeMonths: string[];
  includedTransactionIds: string[];
  excluded: Array<{ transactionId: string; reason: string }>;
  rationale?: string;
}

export class DataQualityService {
  constructor(private readonly repository: ModelRepository, private readonly ids: () => string = crypto.randomUUID.bind(crypto)) {}

  get db() {
    return this.repository.db;
  }

  async completeMonths(): Promise<string[]> {
    const imports = await this.db.statementImports.toArray();
    const months = new Set<string>();
    for (const item of imports) {
      const month = completeMonth(item.periodStart);
      if (item.periodStart === monthStart(month) && item.periodEnd === monthEnd(month) && item.status === 'confirmed') months.add(month);
    }
    return [...months].sort();
  }

  async issues(asOfDate: string, staleBalanceDays = 45): Promise<DataIssue[]> {
    const [settings, accounts, creditAccounts, creditTerms, unmatched, months] = await Promise.all([
      this.db.settings.get('current'),
      this.db.accounts.toArray(),
      this.db.accounts.where('kind').equals('credit').toArray(),
      this.db.creditTerms.toArray(),
      new ClassificationService(this.repository).unmatchedTransfers(),
      this.completeMonths(),
    ]);
    const creditTermsByAccount = new Map(creditTerms.map((terms) => [terms.accountId, terms]));
    const issues: DataIssue[] = [];
    if (!settings?.accountsComplete) issues.push({ code: 'ACCOUNTS_INCOMPLETE', text: 'Подтвердите, что все счета добавлены', sourceIds: [] });
    if (months.length < 3) issues.push({ code: 'INSUFFICIENT_HISTORY', text: `Полных месяцев истории: ${months.length}. Нужно 3 или ручная оценка`, sourceIds: [] });
    if (unmatched.length) issues.push({ code: 'UNMATCHED_TRANSFERS', text: 'Есть односторонние собственные переводы', sourceIds: unmatched.map((item) => item.id) });
    const stale: string[] = [];
    for (const account of accounts) {
      const snapshots = await this.db.balanceSnapshots.where('accountId').equals(account.id).toArray();
      snapshots.sort((left, right) => compareDates(right.asOfDate, left.asOfDate));
      if (!snapshots[0] || daysBetween(snapshots[0].asOfDate, asOfDate) > staleBalanceDays) stale.push(account.id);
    }
    if (stale.length) issues.push({ code: 'STALE_BALANCES', text: 'Есть устаревшие или отсутствующие остатки', sourceIds: stale });
    const incompleteCredit = creditAccounts.filter((account) => {
      const terms = creditTermsByAccount.get(account.id);
      return !terms?.gracePeriodEnd || !terms.confirmedAt;
    });
    if (incompleteCredit.length) issues.push({ code: 'CREDIT_TERMS_INCOMPLETE', text: 'Подтвердите льготный период и условия кредитных счетов', sourceIds: incompleteCredit.map((item) => item.id) });
    return issues;
  }

  async setAccountsComplete(accountsComplete: boolean): Promise<void> {
    const current = await this.db.settings.get('current');
    await this.db.settings.put({
      id: 'current',
      accountsComplete,
      staleBalanceDays: current?.staleBalanceDays ?? 45,
      timeZone: current?.timeZone ?? 'Asia/Yekaterinburg',
    });
    await this.repository.incrementRevision();
  }

  async saveManualExpenseEstimate(amountKopecks: string, rationale: string): Promise<Assumption> {
    const assumption: Assumption = {
      id: this.ids(),
      key: 'baseline-monthly-expenses',
      valueKopecks: amountKopecks,
      rationale,
      source: 'manual',
      confirmed: true,
      validFrom: new Date().toISOString().slice(0, 10),
    };
    await this.db.assumptions.add(assumption);
    await this.repository.incrementRevision();
    return assumption;
  }

  async expenseBasis(): Promise<ExpenseBasis> {
    const months = await this.completeMonths();
    const transactions = await this.db.transactions.toArray();
    const includedTransactionIds: string[] = [];
    const excluded: ExpenseBasis['excluded'] = [];
    let total = 0n;
    for (const transaction of transactions) {
      const version = await this.db.transactionVersions.get(transaction.currentVersionId);
      if (!version) continue;
      const inHistory = months.includes(completeMonth(version.bookedDate));
      if (transaction.classification.flow !== 'expense') {
        excluded.push({ transactionId: transaction.id, reason: 'Не является потребительским расходом' });
      } else if (transaction.classification.oneOff) {
        excluded.push({ transactionId: transaction.id, reason: 'Помечено как разовое событие' });
      } else if (!inHistory) {
        excluded.push({ transactionId: transaction.id, reason: 'Вне полного календарного месяца' });
      } else {
        includedTransactionIds.push(transaction.id);
        total += -BigInt(version.amountKopecks);
      }
    }
    const assumptions = await this.db.assumptions.where('key').equals('baseline-monthly-expenses').toArray();
    const manual = assumptions.at(-1);
    if (months.length >= 3 || !manual) {
      return { averageKopecks: months.length ? (total / BigInt(months.length)).toString() : '0', source: months.length ? 'statement' : 'manual', completeMonths: months, includedTransactionIds, excluded };
    }
    return {
      averageKopecks: manual.valueKopecks ?? '0',
      source: 'manual',
      completeMonths: months,
      includedTransactionIds,
      excluded,
      rationale: manual.rationale,
    };
  }
}
