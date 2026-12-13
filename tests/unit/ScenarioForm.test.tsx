import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ScenarioForm } from '../../src/ui/ScenarioForm';
import type { PurchaseScenario } from '../../src/domain/contracts';

const scenario: PurchaseScenario = { kind: 'purchase', id: 'phone', name: 'телефон', amountKopecks: '12000000', purchaseDate: '2026-12-13', paymentMethods: ['own-funds', 'credit-card'], allowLifestyleChanges: false };

describe('подтверждение параметров', () => {
  it('позволяет исправить покупку и способ оплаты', () => {
    const onConfirm = vi.fn();
    render(<ScenarioForm initialScenario={scenario} accounts={[]} onConfirm={onConfirm} />);
    fireEvent.change(screen.getByLabelText('Название'), { target: { value: 'Новый телефон' } });
    fireEvent.change(screen.getByLabelText('Сумма, ₽'), { target: { value: '130000' } });
    fireEvent.click(screen.getByLabelText('Кредитная карта'));
    fireEvent.click(screen.getByRole('button', { name: 'Рассчитать покупку' }));
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ name: 'Новый телефон', amountKopecks: '13000000', paymentMethods: ['own-funds'] }));
  });
});
