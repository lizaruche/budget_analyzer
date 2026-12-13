import { useEffect, useMemo, useState } from 'react';
import { database } from '../adapters/db';
import { ModelRepository } from '../adapters/repository';
import { ClassificationService } from '../application/classification';
import type { Transaction, TransactionVersion, TransferLink } from '../domain/models';
import { money } from './presentation';

interface Row {
  transaction: Transaction;
  version: TransactionVersion;
}

export function TransactionsScreen() {
  const service = useMemo(() => new ClassificationService(new ModelRepository(database)), []);
  const [rows, setRows] = useState<Row[]>([]);
  const [links, setLinks] = useState<TransferLink[]>([]);
  const [unmatched, setUnmatched] = useState(0);

  async function load() {
    const transactions = await database.transactions.toArray();
    const rows = await Promise.all(transactions.map(async (transaction) => ({ transaction, version: (await database.transactionVersions.get(transaction.currentVersionId))! })));
    setRows(rows);
    setLinks(await database.transferLinks.toArray());
    setUnmatched((await service.unmatchedTransfers()).length);
  }

  useEffect(() => {
    void load();
  }, []);

  async function update(row: Row) {
    await service.updateClassification(row.transaction.id, row.transaction.classification);
    await load();
  }

  return (
    <section className="stack" aria-labelledby="transactions-heading">
      <div><p className="eyebrow">Классификация</p><h2 id="transactions-heading">Операции и переводы</h2></div>
      <button onClick={async () => { await service.detectTransfers(); await load(); }}>Найти собственные переводы</button>
      {unmatched > 0 && <div className="alert error">Односторонних переводов: {unmatched}. Проверьте второй счёт.</div>}
      {links.length > 0 && <div className="card"><h3>Связи переводов</h3>{links.map((link) => <p key={link.id}>{link.status === 'confirmed' ? 'Подтверждённый перевод' : 'Требуется подтверждение'} {link.status === 'suggested' && <button onClick={async () => { await service.confirmTransferLink(link.id); await load(); }}>Подтвердить связь</button>}</p>)}</div>}
      <div className="operation-list">
        {rows.map((row) => (
          <article className="card stack" key={row.transaction.id}>
            <div><strong>{row.version.description}</strong><p>{money(row.version.amountKopecks)}</p></div>
            <label>Категория
              <select value={row.transaction.classification.categoryId} onChange={(event) => void update({ ...row, transaction: { ...row.transaction, classification: { ...row.transaction.classification, categoryId: event.target.value } } })}>
                <option value="other">Другое</option><option value="groceries">Продукты</option><option value="housing">Жильё</option><option value="transport">Транспорт</option><option value="income">Доход</option><option value="transfer">Собственный перевод</option>
              </select>
            </label>
            <label>Регулярность<select value={row.transaction.classification.regularity} onChange={(event) => void update({ ...row, transaction: { ...row.transaction, classification: { ...row.transaction.classification, regularity: event.target.value as 'once' | 'recurring' } } })}><option value="once">Разовая</option><option value="recurring">Регулярная</option></select></label>
            <label className="checkbox"><input type="checkbox" checked={row.transaction.classification.essential} onChange={(event) => void update({ ...row, transaction: { ...row.transaction, classification: { ...row.transaction.classification, essential: event.target.checked } } })} /> Обязательный расход</label>
            <label className="checkbox"><input type="checkbox" checked={row.transaction.classification.oneOff} onChange={(event) => void update({ ...row, transaction: { ...row.transaction, classification: { ...row.transaction.classification, oneOff: event.target.checked } } })} /> Исключить как разовое событие</label>
          </article>
        ))}
      </div>
    </section>
  );
}
