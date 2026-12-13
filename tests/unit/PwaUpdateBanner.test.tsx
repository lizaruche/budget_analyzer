import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BudgetDatabase } from '../../src/adapters/db';
import { beginOperation, resetOperations, UPDATE_AVAILABLE_EVENT } from '../../src/application/operations';
import { configureUpdates } from '../../src/application/updates';
import { PwaUpdateBanner } from '../../src/ui/PwaUpdateBanner';

beforeEach(() => {
  resetOperations();
});

describe('баннер обновления', () => {
  it('применяет обновление после подтверждения', async () => {
    const reload = vi.fn().mockResolvedValue(undefined);
    configureUpdates({ reload, db: { verno: 1 } as BudgetDatabase });
    render(<PwaUpdateBanner />);
    window.dispatchEvent(new Event(UPDATE_AVAILABLE_EVENT));
    fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить и обновить' }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('не перезагружает приложение во время импорта', async () => {
    const reload = vi.fn();
    configureUpdates({ reload, db: { verno: 1 } as BudgetDatabase });
    render(<PwaUpdateBanner />);
    beginOperation();
    window.dispatchEvent(new Event(UPDATE_AVAILABLE_EVENT));
    fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить и обновить' }));
    expect(await screen.findByText('Дождитесь завершения текущей операции перед обновлением.')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });
});
