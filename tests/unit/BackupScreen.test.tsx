import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { database } from '../../src/adapters/db';
import { ModelRepository } from '../../src/adapters/repository';
import { BackupScreen } from '../../src/ui/BackupScreen';
import type { Transaction, TransactionVersion } from '../../src/domain/models';

beforeEach(async () => {
  await new ModelRepository(database).clear();
});

describe('экран резервной копии', () => {
  it('напоминает об устаревшей копии и ручном удалении файлов', async () => {
    await database.backupState.put({ id: 'current', lastExportAt: '2026-01-01T00:00:00Z', lastExportedRevision: 1, currentRevision: 2, persistentStorage: 'unknown' });
    render(<BackupScreen />);
    expect(await screen.findByText(/Копия устарела/)).toBeInTheDocument();
    expect(screen.getByText(/Экспортированные файлы не удаляются автоматически/)).toBeInTheDocument();
  });

  it('удаляет PDF и сохраняет операцию', async () => {
    const transaction: Transaction = { id: 'transaction-1', accountId: 'account-1', currentVersionId: 'version-1', classification: { categoryId: 'other', flow: 'expense', regularity: 'once', essential: false, oneOff: false, updatedBy: 'rule' } };
    const version: TransactionVersion = { id: 'version-1', transactionId: transaction.id, accountId: transaction.accountId, statementImportId: 'import-1', bookedDate: '2026-01-01', bookedTime: '12:00:00', timeZone: 'Europe/Moscow', amountKopecks: '-10000', description: 'Test', fingerprint: 'f-1', parserVersion: 'test', sourcePage: 1 };
    await database.transactions.add(transaction);
    await database.transactionVersions.add(version);
    await database.attachments.add({ id: 'attachment-1', statementImportId: 'import-1', fileName: 'sanitized.pdf', contentType: 'application/pdf', data: new Blob(['PDF']) });
    render(<BackupScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Удалить PDF' }));
    expect(await database.attachments.count()).toBe(0);
    expect(await database.transactions.count()).toBe(1);
  });

  it('требует подтверждение полного удаления', async () => {
    await database.accounts.add({ id: 'account-1', bank: 'manual', bankAccountKey: 'manual-1', name: 'Счёт', kind: 'debit', currency: 'RUB', confirmed: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' });
    render(<BackupScreen />);
    fireEvent.change(screen.getByLabelText('Введите УДАЛИТЬ для подтверждения'), { target: { value: 'УДАЛИТЬ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Удалить локальные данные' }));
    expect(await screen.findByText(/Локальные данные удалены/)).toBeInTheDocument();
    expect(await database.accounts.count()).toBe(0);
  });
});
