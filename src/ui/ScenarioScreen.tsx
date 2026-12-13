import { useEffect, useMemo, useState } from 'react';
import { database } from '../adapters/db';
import { ModelRepository } from '../adapters/repository';
import { ScenarioWorkerClient } from '../adapters/scenarioWorkerClient';
import { ScenarioService } from '../application/scenario';
import { parseFinancialQuery } from '../domain/queryParser';
import type { AnalysisResult, Scenario } from '../domain/contracts';
import type { Account } from '../domain/models';
import { AnalysisResultView } from './AnalysisResultView';
import { ScenarioForm } from './ScenarioForm';
import { errorText, money } from './presentation';

export function ScenarioScreen() {
  const service = useMemo(() => new ScenarioService(new ModelRepository(database), (snapshot, scenario, createdAt) => new ScenarioWorkerClient().analyze(snapshot, scenario, createdAt)), []);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [query, setQuery] = useState('Могу ли я потратить 120000 на телефон?');
  const [scenario, setScenario] = useState<Scenario>();
  const [editing, setEditing] = useState(false);
  const [formVersion, setFormVersion] = useState(0);
  const [result, setResult] = useState<AnalysisResult>();
  const [compare, setCompare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    void database.accounts.toArray().then(setAccounts);
  }, []);

  function parse() {
    const parsed = parseFinancialQuery(query, new Date().toISOString().slice(0, 10));
    setMessage('');
    setResult(undefined);
    setCompare(false);
    if (parsed.kind === 'scenario') {
      setScenario(parsed.scenario);
      setEditing(true);
      setFormVersion((version) => version + 1);
    } else {
      setMessage(parsed.text);
      setScenario(undefined);
      setEditing(false);
    }
  }

  async function analyze(value: Scenario) {
    setBusy(true);
    setMessage('');
    setScenario(value);
    try {
      setResult(await service.analyze(value));
      setEditing(false);
    } catch (reason) {
      setMessage(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack" aria-labelledby="scenario-heading">
      <div><p className="eyebrow">Персональный расчёт</p><h2 id="scenario-heading">Что вы хотите проверить?</h2></div>
      <div className="query-box">
        <label htmlFor="financial-query">Ваш вопрос</label>
        <textarea id="financial-query" rows={3} value={query} onChange={(event) => setQuery(event.target.value)} />
        <button className="primary" disabled={busy} onClick={parse}>Продолжить</button>
      </div>
      {message && <div role="alert" className="alert error">{message}</div>}
      {busy && <div role="status" className="alert success">Выполняется локальный расчёт…</div>}
      {scenario && editing && <ScenarioForm key={formVersion} initialScenario={scenario} accounts={accounts} onConfirm={(value) => void analyze(value)} />}
      {result && !editing && <>
        <AnalysisResultView result={result} />
        <div className="button-row"><button onClick={() => { setEditing(true); setFormVersion((version) => version + 1); }}>Изменить параметры</button>{result.alternatives.length > 0 && <button onClick={() => setCompare(!compare)}>Сравнить планы</button>}</div>
        {compare && <div className="stack" data-testid="alternative-plans">{result.alternatives.map((plan, index) => <article className="card" key={index}><h3>{plan.kind === 'saving' ? 'Накопление' : plan.kind === 'credit-card' ? 'Кредитная карта' : plan.kind === 'mortgage' ? 'Ипотечный сценарий' : 'Собственные средства'}</h3>{plan.maximumAmountKopecks && <p>Максимальная сумма: {money(plan.maximumAmountKopecks)}</p>}{plan.sustainablePaymentKopecks && <p>Устойчивый платёж: {money(plan.sustainablePaymentKopecks)}</p>}{plan.monthlyGapKopecks && <p>Разрыв: {money(plan.monthlyGapKopecks)}</p>}{plan.payments.slice(0, 3).map((payment, paymentIndex) => <p key={paymentIndex}>{payment.date}: {money(payment.amountKopecks)}</p>)}</article>)}</div>}
      </>}
    </section>
  );
}
