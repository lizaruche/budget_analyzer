import type { ModelRepository } from '../adapters/repository';
import { compareDates, scheduleDates } from '../domain/calendar';
import type { CreditTerms, Obligation, ReserveRule } from '../domain/models';

export class PlanningService {
  constructor(private readonly repository: ModelRepository, private readonly ids: () => string = crypto.randomUUID.bind(crypto), private readonly now: () => string = () => new Date().toISOString()) {}

  get db() {
    return this.repository.db;
  }

  async saveObligation(input: Omit<Obligation, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<Obligation> {
    const existing = input.id ? await this.db.obligations.get(input.id) : undefined;
    const timestamp = this.now();
    const obligation: Obligation = {
      ...input,
      id: input.id ?? this.ids(),
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    await this.db.obligations.put(obligation);
    await this.repository.incrementRevision();
    return obligation;
  }

  async saveReserveRule(input: Omit<ReserveRule, 'id'> & { id?: string }): Promise<ReserveRule> {
    const rule: ReserveRule = { ...input, id: input.id ?? this.ids() };
    await this.db.reserveRules.put(rule);
    await this.repository.incrementRevision();
    return rule;
  }

  async saveCreditTerms(input: Omit<CreditTerms, 'id'>): Promise<CreditTerms> {
    const existing = await this.db.creditTerms.where('accountId').equals(input.accountId).first();
    const terms: CreditTerms = { ...input, id: existing?.id ?? this.ids() };
    await this.db.creditTerms.put(terms);
    await this.repository.incrementRevision();
    return terms;
  }

  async scheduledObligations(from: string, to: string): Promise<Array<{ obligation: Obligation; date: string }>> {
    const obligations = await this.db.obligations.toArray();
    return obligations.flatMap((obligation) => scheduleDates(obligation.schedule, from, to)
      .filter((date) => !obligation.schedule.endDate || compareDates(date, obligation.schedule.endDate) <= 0)
      .map((date) => ({ obligation, date })));
  }

  async accountTerms(accountId: string): Promise<{ ownFundsKopecks: string; creditAvailableKopecks: string; reservedKopecks: string }> {
    const account = await this.db.accounts.get(accountId);
    if (!account) throw new Error('ACCOUNT_NOT_FOUND');
    const snapshots = await this.db.balanceSnapshots.where('accountId').equals(accountId).toArray();
    snapshots.sort((left, right) => compareDates(right.asOfDate, left.asOfDate));
    const balance = BigInt(snapshots[0]?.amountKopecks ?? '0');
    const rules = await this.db.reserveRules.where('accountId').equals(accountId).toArray();
    const reserved = rules.reduce((sum, rule) => sum + BigInt(rule.amountKopecks), 0n);
    const terms = await this.db.creditTerms.where('accountId').equals(accountId).first();
    const creditAvailable = terms ? BigInt(terms.limitKopecks) - BigInt(terms.debtKopecks) : 0n;
    return {
      ownFundsKopecks: account.kind === 'credit' ? '0' : (balance - reserved).toString(),
      creditAvailableKopecks: (creditAvailable > 0n ? creditAvailable : 0n).toString(),
      reservedKopecks: reserved.toString(),
    };
  }
}
