import { useEffect, useMemo, useState } from 'react';
import { database } from '../adapters/db';
import { ModelRepository } from '../adapters/repository';
import { StatementAnalyzer } from '../adapters/statementAnalyzer';
import { ImportCoordinator, type ConflictResolution, type ImportPreview } from '../application/importCoordinator';
import { beginOperation, endOperation } from '../application/operations';
import type { Transaction, TransactionVersion } from '../domain/models';
import { operationFingerprint } from '../domain/operationMatching';
import { date, errorText, money } from './presentation';

interface OperationRow {
  transaction: Transaction;
  version: TransactionVersion;
}

export function ImportScreen() {
  const coordinator = useMemo(() => new ImportCoordinator(new ModelRepository(database), (data) => new StatementAnalyzer().analyze(data)), []);
  const [preview, setPreview] = useState<ImportPreview>();
  const [selectedFile, setSelectedFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [acceptWarnings, setAcceptWarnings] = useState(false);
  const [keepPdf, setKeepPdf] = useState(false);
  const [resolutions, setResolutions] = useState<Record<string, ConflictResolution>>({});
  const [operations, setOperations] = useState<OperationRow[]>([]);
  const [sources, setSources] = useState<TransactionVersion[]>();
  const [sourceFiles, setSourceFiles] = useState(new Map<string, string>());

  async function loadOperations() {
    const transactions = await database.transactions.toArray();
    const rows = await Promise.all(transactions.map(async (transaction) => ({
      transaction,
      version: (await database.transactionVersions.get(transaction.currentVersionId))!,
    })));
    setOperations(rows.filter((row) => row.version));
  }

  useEffect(() => {
    void loadOperations();
  }, []);

  async function selectFile(file?: File) {
    if (!file) return;
    setSelectedFile(file);
    setBusy(true);
    beginOperation();
    setError('');
    setNotice('');
    setPreview(undefined);
    setResolutions({});
    setAcceptWarnings(false);
    try {
      setPreview(await coordinator.prepare(new Uint8Array(await file.arrayBuffer()), file.name));
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
      endOperation();
    }
  }

  async function confirm() {
    if (!preview) return;
    setBusy(true);
    beginOperation();
    setError('');
    try {
      await coordinator.confirm(preview.id, {
        acceptWarnings,
        resolutions,
        keepPdf: keepPdf ? selectedFile : undefined,
      });
      setNotice(`Импорт подтверждён: операций в выписке ${preview.statement.operations.length}.`);
      setPreview(undefined);
      setSelectedFile(undefined);
      setSources(undefined);
      await loadOperations();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
      endOperation();
    }
  }

  async function showSources(transactionId: string) {
    const versions = await database.transactionVersions.where('transactionId').equals(transactionId).toArray();
    const imports = await database.statementImports.toArray();
    setSourceFiles(new Map(imports.map((item) => [item.id, item.fileName])));
    setSources(versions);
  }

  const counts = preview ? Object.groupBy(preview.matches, (match) => match.kind) : {};
  const conflicts = preview?.matches.filter((match) => match.kind === 'conflict') ?? [];

  return (
    <section aria-labelledby="import-heading" className="stack">
      <div>
        <p className="eyebrow">Банковские выписки</p>
        <h2 id="import-heading">Импорт операций</h2>
        <p>PDF обрабатывается только на этом устройстве. Сначала проверьте найденные изменения.</p>
      </div>

      <label className="file-picker">
        <span>{busy ? 'Обрабатываем выписку…' : 'Выбрать PDF-выписку'}</span>
        <input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={(event) => void selectFile(event.target.files?.[0])} />
      </label>
      {error && <div role="alert" className="alert error">{error}</div>}
      {notice && <div role="status" className="alert success">{notice}</div>}

      {preview && (
        <div className="card stack" data-testid="import-preview">
          <div>
            <h3>Проверка выписки</h3>
            <p>{preview.fileName} · {date(preview.statement.periodStart)}–{date(preview.statement.periodEnd)}</p>
            <p>Счёт •••• {preview.statement.accountNumber.slice(-4)}</p>
          </div>
          <div className="metrics" aria-label="Сводка операций">
            <span>Новые <strong data-testid="count-new">{counts.new?.length ?? 0}</strong></span>
            <span>Повторные <strong data-testid="count-duplicate">{counts.duplicate?.length ?? 0}</strong></span>
            <span>Изменённые <strong data-testid="count-enrichment">{counts.enrichment?.length ?? 0}</strong></span>
            <span>Конфликты <strong data-testid="count-conflict">{counts.conflict?.length ?? 0}</strong></span>
          </div>
          <ul className="checks">
            {preview.statement.checks.map((check) => <li key={check.code}>{check.code}: {check.status === 'passed' ? 'проверка пройдена' : 'есть расхождение'}</li>)}
          </ul>

          {preview.requiresWarningAcceptance && (
            <label className="checkbox"><input type="checkbox" checked={acceptWarnings} onChange={(event) => setAcceptWarnings(event.target.checked)} /> Я проверил расхождения и принимаю их</label>
          )}

          {conflicts.map((match, index) => {
            const fingerprint = operationFingerprint(match.candidate);
            return (
              <label key={fingerprint} className="conflict">
                Версия операции {index + 1}: {match.candidate.description}
                <select value={resolutions[fingerprint] ?? ''} onChange={(event) => setResolutions((current) => ({ ...current, [fingerprint]: event.target.value as ConflictResolution }))}>
                  <option value="" disabled>Выберите действие</option>
                  <option value="keep-existing">Оставить текущую версию</option>
                  <option value="accept-candidate">Использовать новую версию</option>
                </select>
              </label>
            );
          })}

          <label className="checkbox"><input type="checkbox" checked={keepPdf} onChange={(event) => setKeepPdf(event.target.checked)} /> Сохранить копию PDF локально</label>
          <div className="button-row">
            <button className="primary" disabled={busy} onClick={() => void confirm()}>Подтвердить импорт</button>
            <button disabled={busy} onClick={() => { coordinator.cancel(preview.id); setPreview(undefined); }}>Отмена</button>
          </div>
        </div>
      )}

      {operations.length > 0 && (
        <div className="stack">
          <h3>Операции и источники</h3>
          <div className="operation-list">
            {operations.map(({ transaction, version }) => (
              <article className="operation" key={transaction.id}>
                <div><strong>{version.description}</strong><p>{date(version.bookedDate)} · {version.category ?? version.merchant ?? 'Операция'}</p></div>
                <div className="operation-actions"><span>{money(version.amountKopecks)}</span><button onClick={() => void showSources(transaction.id)}>Источники</button></div>
              </article>
            ))}
          </div>
        </div>
      )}

      {sources && (
        <div className="card" role="region" aria-label="Источники операции">
          <h3>Источники операции</h3>
          {sources.map((version) => (
            <p key={version.id}>{sourceFiles.get(version.statementImportId) ?? 'Выписка'} · страница {version.sourcePage} · {version.parserVersion}</p>
          ))}
          <button onClick={() => setSources(undefined)}>Закрыть источники</button>
        </div>
      )}
    </section>
  );
}
