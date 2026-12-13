import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StorageStatus } from '../../src/ui/StorageStatus';

describe('статус хранилища', () => {
  it('предупреждает при отказе и позволяет повторить запрос', async () => {
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { persisted: async () => false, persist: async () => true },
    });
    render(<StorageStatus />);
    expect(await screen.findByText(/Браузер может удалить локальные данные/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Запросить постоянное хранилище' }));
    expect(await screen.findByText('Постоянное хранилище включено')).toBeInTheDocument();
  });
});
