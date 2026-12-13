import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { database } from '../../src/adapters/db';
import { ModelRepository } from '../../src/adapters/repository';
import { DataQualityScreen } from '../../src/ui/DataQualityScreen';
import type { Transaction, TransactionVersion } from '../../src/domain/models';

beforeEach(async () => {
  await new ModelRepository(database).clear();
});

describe('экран полноты данных', () => {
  it('показывает отсутствующие счета и менее трёх месяцев', async () => {
    render(<DataQualityScreen />);
    expect(await screen.findByText('Подтвердите, что все счета добавлены')).toBeInTheDocument();
    expect(screen.getByText(/Полных месяцев истории: 0/)).toBeInTheDocument();
  });

  it('показывает незаполненные условия кредита', async () => {
    await database.accounts.add({ id: 'credit', bank: 'manual', bankAccountKey: 'credit', name: 'Кредитная карта', kind: 'credit', currency: 'RUB', confirmed: true, createdAt: '2026-12-13', updatedAt: '2026-12-13' });
    render(<DataQualityScreen />);
    expect(await screen.findByText('Подтвердите льготный период и условия кредитных счетов')).toBeInTheDocument();
  });

  it('раскрывает основание среднемесячного расхода', async () => {
    for (const [index, month] of ['2026-09', '2026-10', '2026-11'].entries()) {
      const end = ['2026-09-30', '2026-10-31', '2026-11-30'][index]!;
      await database.statementImports.add({ id: `import-${month}`, fileName: 'sanitized.pdf', fileSha256: `hash-${month}`, bank: 'rocket', accountNumber: 'account', periodStart: `${month}-01`, periodEnd: end, importedAt: '2026-12-13', parserVersion: 'test', status: 'confirmed', checks: [] });
      const id = `transaction-${month}`;
      const transaction: Transaction = { id, accountId: 'account', currentVersionId: `version-${month}`, classification: { categoryId: 'other', flow: 'expense', regularity: 'recurring', essential: false, oneOff: false, updatedBy: 'rule' } };
      const version: TransactionVersion = { id: transaction.currentVersionId, transactionId: id, accountId: 'account', statementImportId: `import-${month}`, bookedDate: `${month}-15`, bookedTime: '12:00:00', timeZone: 'Europe/Moscow', amountKopecks: '-60000', description: 'Test', fingerprint: `f-${month}`, parserVersion: 'test', sourcePage: 1 };
      await database.transactions.add(transaction);
      await database.transactionVersions.add(version);
    }
    render(<DataQualityScreen />);
    expect(await screen.findByText('600,00 ₽')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Основание показателя' }));
    expect(screen.getByTestId('expense-basis-details')).toHaveTextContent('Учтено операций: 3');
    expect(screen.getByTestId('expense-basis-details')).toHaveTextContent('2026-09, 2026-10, 2026-11');
  });
});
