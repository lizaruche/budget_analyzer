import { useEffect, useMemo, useState } from 'react';
import { database, type Attachment } from '../adapters/db';
import { saveBackupFile } from '../adapters/backupFileGateway';
import type { BackupEnvelope } from '../adapters/backupCodec';
import { BackupService } from '../application/backup';
import { RestoreService, type RestorePreview } from '../application/restore';
import { errorText } from './presentation';

export function BackupScreen() {
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [restoreFile, setRestoreFile] = useState<File>();
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [preview, setPreview] = useState<RestorePreview>();
  const [backupStatus, setBackupStatus] = useState<{ lastExportAt?: string; outdated: boolean }>();
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const restoreService = useMemo(() => new RestoreService(database), []);
  const backupService = useMemo(() => new BackupService(database), []);

  async function load() {
    setBackupStatus(await backupService.status());
    setAttachments(await database.attachments.toArray());
  }

  useEffect(() => {
    void load();
  }, []);

  async function exportBackup(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const backup = await backupService.export(passphrase);
      const method = await saveBackupFile(backup.blob, backup.fileName);
      setMessage(method === 'shared' ? 'Копия создана. Сохраните файл в «Файлы» или iCloud Drive.' : 'Копия скачана. Сохраните её в «Файлы» или iCloud Drive.');
      setPassphrase('');
      await load();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack" aria-labelledby="backup-heading">
      <div><p className="eyebrow">Переносимые данные</p><h2 id="backup-heading">Резервная копия</h2><p>Файл шифруется вашей парольной фразой. Финансовые данные не отправляются на сервер.</p></div>
      <div className={`alert ${backupStatus?.outdated ? 'error' : 'success'}`}>
        {backupStatus?.outdated ? 'Копия устарела: после последнего экспорта данные изменились.' : backupStatus?.lastExportAt ? `Последний экспорт: ${backupStatus.lastExportAt}` : 'Резервная копия ещё не создана.'}
      </div>
      <form className="card stack" onSubmit={(event) => void exportBackup(event)}>
        <label>Парольная фраза<input required type="password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} autoComplete="new-password" /></label>
        <button className="primary" disabled={busy} type="submit">Создать зашифрованную копию</button>
      </form>
      {message && <div role="status" className="alert success">{message}</div>}
      {error && <div role="alert" className="alert error">{error}</div>}
      <div className="card"><h3>Хранение в iCloud</h3><p>После экспорта выберите «Сохранить в Файлы» → iCloud Drive. Автоматическая синхронизация в PWA не используется.</p></div>
      <form className="card stack" onSubmit={async (event) => {
        event.preventDefault();
        if (!restoreFile) return;
        setError('');
        try {
          const envelope = JSON.parse(await restoreFile.text()) as BackupEnvelope;
          setPreview(await restoreService.preview(envelope, restorePassphrase));
        } catch (reason) {
          setPreview(undefined);
          setError(errorText(reason));
        }
      }}>
        <h3>Восстановление из копии</h3>
        <label>Файл резервной копии<input required type="file" accept=".json,.budget,application/json" onChange={(event) => setRestoreFile(event.target.files?.[0])} /></label>
        <label>Парольная фраза<input required type="password" value={restorePassphrase} onChange={(event) => setRestorePassphrase(event.target.value)} autoComplete="current-password" /></label>
        <button type="submit">Проверить копию</button>
      </form>
      {preview && <div className="card stack" data-testid="restore-preview">
        <h3>Копия проверена</h3><p>Создана: {preview.createdAt}</p><p>Записей: {preview.recordCount}</p>
        <p>Перед заменой создайте резервную копию текущего состояния. Активная модель будет заменена после подтверждения.</p>
        <div className="button-row"><button className="primary" onClick={async () => {
          setError('');
          try {
            await restoreService.confirm(preview.id);
            setPreview(undefined);
            setMessage('Данные восстановлены из резервной копии.');
          } catch (reason) {
            setError(errorText(reason));
          }
        }}>Подтвердить замену</button><button onClick={() => { restoreService.cancel(preview.id); setPreview(undefined); }}>Отмена</button></div>
      </div>}
      <div className="card stack"><h3>Сохранённые PDF</h3>{attachments.map((attachment) => <p key={attachment.id}>{attachment.fileName} <button onClick={async () => { await backupService.deleteAttachment(attachment.id); await load(); }}>Удалить PDF</button></p>)}</div>
      <form className="card stack" onSubmit={async (event) => {
        event.preventDefault();
        if (deleteConfirmation !== 'УДАЛИТЬ') return;
        await backupService.deleteAllLocalData();
        setDeleteConfirmation('');
        setPreview(undefined);
        setAttachments([]);
        setMessage('Локальные данные удалены. Ранее экспортированные файлы остались в выбранных вами местах.');
        await load();
      }}>
        <h3>Удаление локальных данных</h3><p>Экспортированные файлы не удаляются автоматически. Их можно удалить вручную через «Файлы».</p>
        <label>Введите УДАЛИТЬ для подтверждения<input value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} /></label>
        <button type="submit">Удалить локальные данные</button>
      </form>
    </section>
  );
}
