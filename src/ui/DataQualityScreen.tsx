import { useEffect, useMemo, useState } from 'react';
import { database } from '../adapters/db';
import { ModelRepository } from '../adapters/repository';
import { DataQualityService, type DataIssue, type ExpenseBasis } from '../application/dataQuality';
import { parseRubles, serializeMoney } from '../domain/money';
import { errorText, money } from './presentation';

export function DataQualityScreen() {
  const service = useMemo(() => new DataQualityService(new ModelRepository(database)), []);
  const [issues, setIssues] = useState<DataIssue[]>([]);
  const [basis, setBasis] = useState<ExpenseBasis>();
  const [accountsComplete, setAccountsComplete] = useState(false);
  const [details, setDetails] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    setIssues(await service.issues(new Date().toISOString().slice(0, 10)));
    setBasis(await service.expenseBasis());
    setAccountsComplete((await database.settings.get('current'))?.accountsComplete ?? false);
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <section className="stack" aria-labelledby="quality-heading">
      <div><p className="eyebrow">Достоверность расчётов</p><h2 id="quality-heading">Полнота данных</h2></div>
      <label className="checkbox card"><input type="checkbox" checked={accountsComplete} onChange={async (event) => { await service.setAccountsComplete(event.target.checked); await load(); }} /> Все мои счета добавлены в приложение</label>
      {issues.length === 0 ? <div className="alert success">Финансовая модель заполнена</div> : <div className="stack">{issues.map((issue) => <div className="alert error" key={issue.code}>{issue.text}</div>)}</div>}
      {basis && <div className="card stack">
        <h3>Среднемесячный расход</h3>
        <strong>{money(basis.averageKopecks)}</strong>
        <p>Источник: {basis.source === 'statement' ? 'операции из выписок' : 'ручная оценка'} · полных месяцев: {basis.completeMonths.length}</p>
        <button onClick={() => setDetails(!details)}>Основание показателя</button>
        {details && <div data-testid="expense-basis-details">
          <p>Период: {basis.completeMonths.length ? basis.completeMonths.join(', ') : 'ручная оценка'}</p>
          <p>Учтено операций: {basis.includedTransactionIds.length}</p>
          {basis.rationale && <p>Обоснование: {basis.rationale}</p>}
          <h4>Исключения</h4>
          {basis.excluded.map((item) => <p key={item.transactionId}>{item.transactionId}: {item.reason}</p>)}
        </div>}
      </div>}
      <form className="card stack" onSubmit={async (event) => {
        event.preventDefault();
        setError('');
        try {
          const form = new FormData(event.currentTarget);
          await service.saveManualExpenseEstimate(serializeMoney(parseRubles(String(form.get('amount')))), String(form.get('rationale')));
          await load();
        } catch (reason) {
          setError(errorText(reason));
        }
      }}>
        <h3>Ручная оценка расходов</h3><p>Используется, если полных месяцев меньше трёх.</p>
        <label>Расходы в месяц, ₽<input name="amount" required inputMode="decimal" /></label>
        <label>Обоснование<textarea name="rationale" required /></label>
        <button type="submit">Сохранить оценку</button>
      </form>
      {error && <div role="alert" className="alert error">{error}</div>}
    </section>
  );
}
