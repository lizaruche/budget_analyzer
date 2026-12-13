import { useState } from 'react';
import { AccountsScreen } from './AccountsScreen';
import { BackupScreen } from './BackupScreen';
import { DataQualityScreen } from './DataQualityScreen';
import { ImportScreen } from './ImportScreen';
import { PlanningScreen } from './PlanningScreen';
import { PwaUpdateBanner } from './PwaUpdateBanner';
import { ScenarioScreen } from './ScenarioScreen';
import { StorageStatus } from './StorageStatus';
import { TransactionsScreen } from './TransactionsScreen';

export function App() {
  const [screen, setScreen] = useState<'scenario' | 'import' | 'accounts' | 'transactions' | 'planning' | 'quality' | 'backup'>('scenario');
  return (
    <main className="app-shell">
      <header className="app-header">
        <p className="eyebrow">Личные финансы</p>
        <h1>Финансовый советник</h1>
        <p>Оценка покупок и регулярных платежей с учётом вашего уровня жизни.</p>
      </header>
      <StorageStatus />
      <PwaUpdateBanner />
      <nav className="tabs" aria-label="Разделы приложения">
        <button aria-current={screen === 'scenario' ? 'page' : undefined} onClick={() => setScreen('scenario')}>Советник</button>
        <button aria-current={screen === 'import' ? 'page' : undefined} onClick={() => setScreen('import')}>Импорт</button>
        <button aria-current={screen === 'accounts' ? 'page' : undefined} onClick={() => setScreen('accounts')}>Счета</button>
        <button aria-current={screen === 'transactions' ? 'page' : undefined} onClick={() => setScreen('transactions')}>Операции</button>
        <button aria-current={screen === 'planning' ? 'page' : undefined} onClick={() => setScreen('planning')}>Параметры</button>
        <button aria-current={screen === 'quality' ? 'page' : undefined} onClick={() => setScreen('quality')}>Качество данных</button>
        <button aria-current={screen === 'backup' ? 'page' : undefined} onClick={() => setScreen('backup')}>Резервная копия</button>
      </nav>
      {screen === 'scenario' && <ScenarioScreen />}
      {screen === 'import' && <ImportScreen />}
      {screen === 'accounts' && <AccountsScreen />}
      {screen === 'transactions' && <TransactionsScreen />}
      {screen === 'planning' && <PlanningScreen />}
      {screen === 'quality' && <DataQualityScreen />}
      {screen === 'backup' && <BackupScreen />}
    </main>
  );
}
