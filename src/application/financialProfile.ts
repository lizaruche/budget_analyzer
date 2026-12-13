import type { ModelRepository } from '../adapters/repository';
import { compareDates, daysBetween } from '../domain/calendar';
import type { Account, AccountKind, BalanceSnapshot } from '../domain/models';

export interface AccountBalanceView {
  account: Account;
  latest?: BalanceSnapshot;
  stale: boolean;
  historyCount: number;
}

export class FinancialProfileService {
  constructor(
    private readonly repository: ModelRepository,
    private readonly ids: () => string = crypto.randomUUID.bind(crypto),
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  get db() {
    return this.repository.db;
  }

  async addManualAccount(input: { name: string; kind: AccountKind; amountKopecks: string; asOfDate: string; timeZone: string }): Promise<Account> {
    const id = this.ids();
    const timestamp = this.now();
    const account: Account = {
      id,
      bank: 'manual',
      bankAccountKey: `manual:${id}`,
      name: input.name,
      kind: input.kind,
      currency: 'RUB',
      confirmed: true,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.repository.exclusive(async () => {
      await this.db.accounts.add(account);
      await this.db.balanceSnapshots.add({
        id: this.ids(),
        accountId: id,
        amountKopecks: input.amountKopecks,
        asOfDate: input.asOfDate,
        source: 'manual',
        createdAt: timestamp,
      });
      await this.repository.incrementRevision();
    });
    return account;
  }

  async addBalanceSnapshot(accountId: string, amountKopecks: string, asOfDate: string): Promise<BalanceSnapshot> {
    if (!await this.db.accounts.get(accountId)) throw new Error('ACCOUNT_NOT_FOUND');
    const snapshot: BalanceSnapshot = {
      id: this.ids(),
      accountId,
      amountKopecks,
      asOfDate,
      source: 'manual',
      createdAt: this.now(),
    };
    await this.db.balanceSnapshots.add(snapshot);
    await this.repository.incrementRevision();
    return snapshot;
  }

  async balanceHistory(accountId: string): Promise<BalanceSnapshot[]> {
    const history = await this.db.balanceSnapshots.where('accountId').equals(accountId).toArray();
    return history.sort((left, right) => compareDates(right.asOfDate, left.asOfDate) || right.createdAt.localeCompare(left.createdAt));
  }

  async accountsWithBalances(asOfDate: string, staleBalanceDays = 45): Promise<AccountBalanceView[]> {
    const accounts = await this.db.accounts.toArray();
    return Promise.all(accounts.map(async (account) => {
      const history = await this.balanceHistory(account.id);
      const latest = history[0];
      return {
        account,
        latest,
        stale: !latest || daysBetween(latest.asOfDate, asOfDate) > staleBalanceDays,
        historyCount: history.length,
      };
    }));
  }
}
