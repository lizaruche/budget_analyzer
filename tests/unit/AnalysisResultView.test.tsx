import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AnalysisResultView } from '../../src/ui/AnalysisResultView';
import type { AnalysisResult } from '../../src/domain/contracts';

const result: AnalysisResult = {
  schemaVersion: '1.0.0',
  algorithmVersion: 'affordability-1',
  createdAt: '2026-01-01T00:00:00Z',
  status: 'yes',
  scenario: { kind: 'purchase', id: 'phone', name: 'телефон', amountKopecks: '12000000', purchaseDate: '2026-01-15', paymentMethods: ['own-funds'], allowLifestyleChanges: false },
  reasons: ['Первая', 'Вторая', 'Третья', 'Четвёртая'].map((text, index) => ({ code: `R${index}`, text, sourceIds: ['account-1'] })),
  plan: { kind: 'own-funds', payments: [{ date: '2026-01-15', amountKopecks: '12000000', accountId: 'account-1', purpose: 'purchase' }] },
  alternatives: [],
  metrics: [{ key: 'balance', valueKopecks: '20000000', sourceIds: ['account-1'] }],
  assumptions: [{ id: 'rule', text: 'Консервативный прогноз', sourceIds: ['2025-12'] }],
  dataIssues: [],
};

describe('экран результата', () => {
  it('показывает не более трёх пунктов и открывает допущения и источники', () => {
    render(<AnalysisResultView result={result} />);
    expect(screen.getByTestId('response-bullets').children).toHaveLength(3);
    expect(screen.getByText('120 000,00 ₽ собственными средствами', { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Полная расшифровка' }));
    expect(screen.getByText('Консервативный прогноз')).toBeInTheDocument();
    expect(screen.getAllByText(/account-1/).length).toBeGreaterThan(0);
    expect(screen.getByTestId('analysis-details')).toHaveTextContent('balance: 200 000,00 ₽');
  });
});
