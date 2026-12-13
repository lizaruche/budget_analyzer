import { useEffect, useState } from 'react';
import { activeOperationCount, OPERATIONS_CHANGED_EVENT, UPDATE_AVAILABLE_EVENT } from '../application/operations';
import { applyPendingUpdate } from '../application/updates';
import { errorText } from './presentation';

export function PwaUpdateBanner() {
  const [available, setAvailable] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const show = () => setAvailable(true);
    window.addEventListener(UPDATE_AVAILABLE_EVENT, show);
    window.addEventListener(OPERATIONS_CHANGED_EVENT, show);
    return () => {
      window.removeEventListener(UPDATE_AVAILABLE_EVENT, show);
      window.removeEventListener(OPERATIONS_CHANGED_EVENT, show);
    };
  }, []);

  if (!available) return null;
  return (
    <div className="update-banner" role="status">
      <span>Доступно обновление приложения.</span>
      <button onClick={async () => {
        setError('');
        try {
          await applyPendingUpdate();
        } catch (reason) {
          setError(errorText(reason));
        }
      }}>Подтвердить и обновить</button>
      {activeOperationCount() > 0 && <span>Дождитесь завершения текущей операции.</span>}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
