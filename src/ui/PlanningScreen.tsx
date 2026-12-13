import { useEffect, useMemo, useState } from 'react';
import { database } from '../adapters/db';
import { ModelRepository } from '../adapters/repository';
import { PlanningService } from '../application/planning';
import type { Account, CreditTerms, Obligation, ReserveRule } from '../domain/models';
import { formatRubles, kopecks, parseRubles, serializeMoney } from '../domain/money';
import { date, errorText, money } from './presentation';

export function PlanningScreen() {
  const service = useMemo(() => new PlanningService(new ModelRepository(database)), []);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState('');
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [reserves, setReserves] = useState<ReserveRule[]>([]);
  const [credit, setCredit] = useState<CreditTerms>();
  const [terms, setTerms] = useState<{ ownFundsKopecks: string; creditAvailableKopecks: string; reservedKopecks: string }>();
  const [error, setError] = useState('');

  useEffect(() => {
    void database.accounts.toArray().then((items) => {
      setAccounts(items);
      if (!accountId && items[0]) setAccountId(items[0].id);
    });
  }, []);

  async function load() {
    if (!accountId) return;
    setObligations(await database.obligations.where('accountId').equals(accountId).toArray());
    setReserves(await database.reserveRules.where('accountId').equals(accountId).toArray());
    setCredit(await database.creditTerms.where('accountId').equals(accountId).first());
    setTerms(await service.accountTerms(accountId));
  }

  useEffect(() => {
    void load();
  }, [accountId]);

  async function save(action: () => Promise<unknown>) {
    setError('');
    try {
      await action();
      await load();
    } catch (reason) {
      setError(errorText(reason));
    }
  }

  return (
    <section className="stack" aria-labelledby="planning-heading">
      <div><p className="eyebrow">Условия и обязательства</p><h2 id="planning-heading">Финансовые параметры</h2></div>
      <label>Счёт<select value={accountId} onChange={(event) => setAccountId(event.target.value)}>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
      {terms && <div className="metrics"><span>Собственные свободные<strong>{money(terms.ownFundsKopecks)}</strong></span><span>Резервы<strong>{money(terms.reservedKopecks)}</strong></span><span>Кредитный лимит<strong>{money(terms.creditAvailableKopecks)}</strong></span></div>}
      {error && <div role="alert" className="alert error">{error}</div>}
      {accountId && <>
        <form className="card stack" onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void save(() => service.saveObligation({
            accountId,
            name: String(form.get('name')),
            direction: String(form.get('direction')) as 'payment' | 'income',
            amountKopecks: serializeMoney(parseRubles(String(form.get('amount')))),
            schedule: { frequency: String(form.get('frequency')) as 'once' | 'monthly' | 'yearly', startDate: String(form.get('startDate')), ...(form.get('endDate') ? { endDate: String(form.get('endDate')) } : {}) },
            certainty: 'confirmed',
          }));
          event.currentTarget.reset();
        }}>
          <h3>Денежный поток</h3>
          <label>Название<input name="name" required placeholder="Страховой взнос" /></label>
          <label>Тип<select name="direction"><option value="payment">Платёж</option><option value="income">Поступление</option></select></label>
          <label>Сумма, ₽<input name="amount" required inputMode="decimal" defaultValue="0" /></label>
          <label>Повторение<select name="frequency"><option value="once">Один раз</option><option value="monthly">Ежемесячно</option><option value="yearly">Ежегодно</option></select></label>
          <label>Первая дата<input name="startDate" type="date" required /></label>
          <label>Дата окончания<input name="endDate" type="date" /></label>
          <button className="primary" type="submit">Сохранить поток</button>
        </form>

        <form className="card stack" onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void save(() => service.saveReserveRule({ accountId, name: String(form.get('reserveName')), kind: String(form.get('kind')) as ReserveRule['kind'], amountKopecks: serializeMoney(parseRubles(String(form.get('reserveAmount')))), allowUse: false }));
          event.currentTarget.reset();
        }}>
          <h3>Резерв или неснижаемый остаток</h3>
          <label>Название<input name="reserveName" required /></label>
          <label>Тип<select name="kind"><option value="minimum-balance">Неснижаемый остаток</option><option value="reserve">Резерв</option><option value="goal">Целевое накопление</option></select></label>
          <label>Сумма, ₽<input name="reserveAmount" required inputMode="decimal" defaultValue="0" /></label>
          <button type="submit">Сохранить резерв</button>
        </form>

        <form className="card stack" onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void save(() => service.saveCreditTerms({
            accountId,
            limitKopecks: serializeMoney(parseRubles(String(form.get('limit')))),
            debtKopecks: serializeMoney(parseRubles(String(form.get('debt')))),
            gracePeriodEnd: form.get('gracePeriodEnd') ? String(form.get('gracePeriodEnd')) : undefined,
            minimumPaymentKopecks: serializeMoney(parseRubles(String(form.get('minimumPayment')))),
            interestRateBasisPoints: form.get('rate') ? serializeMoney(parseRubles(String(form.get('rate')))) : undefined,
            feeKopecks: serializeMoney(parseRubles(String(form.get('fee')))),
            confirmedAt: new Date().toISOString().slice(0, 10),
          }));
        }}>
          <h3>Условия кредитного продукта</h3>
          <label>Лимит, ₽<input name="limit" required inputMode="decimal" defaultValue={credit ? formatRubles(kopecks(credit.limitKopecks)) : '0'} /></label>
          <label>Текущий долг, ₽<input name="debt" required inputMode="decimal" defaultValue={credit ? formatRubles(kopecks(credit.debtKopecks)) : '0'} /></label>
          <label>Конец льготного периода<input name="gracePeriodEnd" type="date" defaultValue={credit?.gracePeriodEnd} /></label>
          <label>Минимальный платёж, ₽<input name="minimumPayment" required inputMode="decimal" defaultValue={credit ? formatRubles(kopecks(credit.minimumPaymentKopecks)) : '0'} /></label>
          <label>Ставка, % годовых<input name="rate" inputMode="decimal" defaultValue={credit?.interestRateBasisPoints ? formatRubles(kopecks(credit.interestRateBasisPoints)) : ''} /></label>
          <label>Комиссия, ₽<input name="fee" required inputMode="decimal" defaultValue={credit ? formatRubles(kopecks(credit.feeKopecks)) : '0'} /></label>
          <button type="submit">Сохранить кредитные условия</button>
        </form>
      </>}
      <div className="card"><h3>Сохранённые потоки</h3>{obligations.map((item) => <p key={item.id}>{item.name}: {money(item.amountKopecks)} · {item.direction === 'payment' ? 'платёж' : 'поступление'} · с {date(item.schedule.startDate)}</p>)}</div>
      <div className="card"><h3>Резервы</h3>{reserves.map((item) => <p key={item.id}>{item.name}: {money(item.amountKopecks)}</p>)}</div>
    </section>
  );
}
