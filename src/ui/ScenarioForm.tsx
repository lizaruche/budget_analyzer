import { useState } from 'react';
import type { Account } from '../domain/models';
import type { Scenario } from '../domain/contracts';
import { formatRubles, kopecks, parseRubles, serializeMoney } from '../domain/money';

export function ScenarioForm({ initialScenario, accounts, onConfirm }: { initialScenario: Scenario; accounts: Account[]; onConfirm: (scenario: Scenario) => void }) {
  const [scenario, setScenario] = useState(initialScenario);
  const [amount, setAmount] = useState(initialScenario.kind === 'purchase' ? formatRubles(kopecks(initialScenario.amountKopecks)) : initialScenario.targetPaymentKopecks ? formatRubles(kopecks(initialScenario.targetPaymentKopecks)) : '');

  if (scenario.kind === 'purchase') {
    return (
      <form className="card stack" onSubmit={(event) => {
        event.preventDefault();
        onConfirm({ ...scenario, amountKopecks: serializeMoney(parseRubles(amount)) });
      }}>
        <h3>Подтвердите параметры покупки</h3>
        <label>Название<input required value={scenario.name} onChange={(event) => setScenario({ ...scenario, name: event.target.value })} /></label>
        <label>Сумма, ₽<input required inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
        <label>Дата покупки<input required type="date" value={scenario.purchaseDate} onChange={(event) => setScenario({ ...scenario, purchaseDate: event.target.value })} /></label>
        <label className="checkbox"><input type="checkbox" checked={scenario.paymentMethods.includes('own-funds')} onChange={(event) => {
          const methods = scenario.paymentMethods.filter((method) => method !== 'own-funds');
          setScenario({ ...scenario, paymentMethods: event.target.checked ? [...methods, 'own-funds'] : methods });
        }} /> Собственные средства</label>
        <label className="checkbox"><input type="checkbox" checked={scenario.paymentMethods.includes('credit-card')} onChange={(event) => {
          const methods = scenario.paymentMethods.filter((method) => method !== 'credit-card');
          setScenario({ ...scenario, paymentMethods: event.target.checked ? [...methods, 'credit-card'] : methods });
        }} /> Кредитная карта</label>
        {scenario.paymentMethods.includes('credit-card') && <label>Кредитный счёт<select required value={scenario.creditAccountId ?? ''} onChange={(event) => setScenario({ ...scenario, creditAccountId: event.target.value })}><option value="" disabled>Выберите счёт</option>{accounts.filter((account) => account.kind === 'credit').map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>}
        <button className="primary" type="submit">Рассчитать покупку</button>
      </form>
    );
  }

  return (
    <form className="card stack" onSubmit={(event) => {
      event.preventDefault();
      onConfirm({ ...scenario, targetPaymentKopecks: amount ? serializeMoney(parseRubles(amount)) : undefined });
    }}>
      <h3>Подтвердите параметры ипотеки</h3>
      <label>Целевой платёж, ₽ (необязательно)<input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <label className="checkbox"><input type="checkbox" checked={scenario.allowLifestyleChanges} onChange={(event) => setScenario({ ...scenario, allowLifestyleChanges: event.target.checked })} /> Разрешить сценарии изменения расходов</label>
      <button className="primary" type="submit">Рассчитать ипотечный платёж</button>
    </form>
  );
}
