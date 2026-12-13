import { useMemo, useState } from 'react';
import type { AnalysisResult } from '../domain/contracts';
import { ResponseService } from '../application/formatter';
import { money } from './presentation';

export function AnalysisResultView({ result }: { result: AnalysisResult }) {
  const response = useMemo(() => new ResponseService().format(result), [result]);
  const [details, setDetails] = useState(false);
  return (
    <article className={`card stack result ${result.status}`} data-testid="analysis-result">
      <div>
        <p className="eyebrow">{response.status}</p>
        <h3>{response.summary}</h3>
      </div>
      <ol data-testid="response-bullets">{response.bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}</ol>
      <button onClick={() => setDetails(!details)}>Полная расшифровка</button>
      {details && <div className="stack" data-testid="analysis-details">
        <section><h4>Причины и ограничения</h4>{result.reasons.map((reason, index) => <p key={index}>{reason.text} {reason.amountKopecks !== undefined && money(reason.amountKopecks)} {reason.date} {reason.sourceIds.length > 0 && <small>Источники: {reason.sourceIds.join(', ')}</small>}</p>)}</section>
        <section><h4>Метрики</h4>{result.metrics.map((metric) => <p key={metric.key}>{metric.key}: {money(metric.valueKopecks)} <small>Источники: {metric.sourceIds.join(', ')}</small></p>)}</section>
        <section><h4>План</h4>{result.plan?.payments.map((payment, index) => <p key={index}>{payment.date}: {money(payment.amountKopecks)} · счёт {payment.accountId}</p>)}</section>
        <section><h4>Допущения</h4>{result.assumptions.map((assumption) => <p key={assumption.id}>{assumption.text} <small>Источники: {assumption.sourceIds.join(', ') || 'расчётное правило'}</small></p>)}</section>
      </div>}
    </article>
  );
}
