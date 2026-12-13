import { useEffect, useState } from 'react';
import { database } from '../adapters/db';
import { requestPersistentStorage, storageStatus, type StorageDurabilityStatus } from '../adapters/storageDurability';

export function StorageStatus() {
  const [status, setStatus] = useState<StorageDurabilityStatus>();

  useEffect(() => {
    void storageStatus(database).then(setStatus);
  }, []);

  if (!status) return null;
  return (
    <div className={`storage-status ${status === 'granted' ? 'success' : 'warning'}`} role="status">
      {status === 'granted' ? 'Постоянное хранилище включено' : status === 'denied' ? 'Браузер может удалить локальные данные. Создайте резервную копию.' : 'Постоянное хранилище не поддерживается. Создайте резервную копию.'}
      {status !== 'granted' && <button onClick={async () => setStatus(await requestPersistentStorage(database))}>Запросить постоянное хранилище</button>}
    </div>
  );
}
