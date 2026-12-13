import { useEffect, useMemo, useState } from 'react';
import { database } from '../adapters/db';
import { ModelRepository } from '../adapters/repository';
import { FinancialProfileService, type AccountBalanceView } from '../application/financialProfile';
import { parseRubles, serializeMoney } from '../domain/money';
import { date, errorText, money } from './presentation';

export function AccountsScreen() {
  const service = useMemo(() => new FinancialProfileService(new ModelRepository(database)), []);
  const [accounts, setAccounts] = useState<AccountBalanceView[]>([]);
  const [name, setName] = useState('Наличные');
  const [kind, setKind] = useState<'debit' | 'credit' | 'savings' | 'cash'>('cash');
  const [balance, setBalance] = useState('0');
  const [asOfDate, setAsOfDate] = useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = useState('');
  const [historyAccount, setHistoryAccount] = useState<string>();

  async function load() {
    setAccounts(await service.accountsWithBalances(new Date().toISOString().slice(0, 10)));
  }

  useEffect(() => {
    void load();
  }, []);

  async function addAccount(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    try {
      await service.addManualAccount({ name, kind, amountKopecks: serializeMoney(parseRubles(balance)), asOfDate, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      setName('');
      setBalance('0');
      await load();
    } catch (reason) {
      setError(errorText(reason));
    }
  }

  return (
    <section className="stack" aria-labelledby="accounts-heading">
      <div><p className="eyebrow">Финансовая модель</p><h2 id="accounts-heading">Счета и остатки</h2></div>
      <form className="card stack" onSubmit={(event) => void addAccount(event)}>
        <h3>Добавить счёт вручную</h3>
        <label>Название<input required value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>Тип<select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}><option value="cash">Наличные</option><option value="debit">Дебетовый</option><option value="savings">Накопительный</option><option value="credit">Кредитный</option></select></label>
        <label>Остаток, ₽<input required inputMode="decimal" value={balance} onChange={(event) => setBalance(event.target.value)} /></label>
        <label>Дата остатка<input required type="date" value={asOfDate} onChange={(event) => setAsOfDate(event.target.value)} /></label>
        <button className="primary" type="submit">Добавить счёт</button>
      </form>
      {error && <div className="alert error" role="alert">{error}</div>}
      <div className="operation-list">
        {accounts.map((view) => (
          <article className="card" key={view.account.id}>
            <h3>{view.account.name}</h3>
            <p>{view.latest ? money(view.latest.amountKopecks) : 'Остаток не задан'} · {view.latest ? `на ${date(view.latest.asOfDate)}` : 'нет подтверждения'}</p>
            <p>{view.stale ? 'Остаток устарел' : 'Остаток актуален'} · источник: {view.latest?.source === 'statement' ? 'выписка' : 'вручную'}</p>
            <button onClick={() => setHistoryAccount(historyAccount === view.account.id ? undefined : view.account.id)}>История остатков ({view.historyCount})</button>
            {historyAccount === view.account.id && <BalanceHistory accountId={view.account.id} service={service} />}
          </article>
        ))}
      </div>
    </section>
  );
}

function BalanceHistory({ accountId, service }: { accountId: string; service: FinancialProfileService }) {
  const [history, setHistory] = useState<Awaited<ReturnType<FinancialProfileService['balanceHistory']>>>([]);
  useEffect(() => {
    void service.balanceHistory(accountId).then(setHistory);
  }, [accountId, service]);
  return <ul>{history.map((snapshot) => <li key={snapshot.id}>{date(snapshot.asOfDate)} — {money(snapshot.amountKopecks)}</li>)}</ul>;
}
