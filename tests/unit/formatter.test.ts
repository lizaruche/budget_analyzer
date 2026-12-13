import { describe, expect, it } from 'vitest';
import type { AnalysisResult } from '../../src/domain/contracts';
import { ResponseService } from '../../src/application/formatter';

function result(status: AnalysisResult['status']): AnalysisResult {
  return {
    schemaVersion: '1.0.0',
    algorithmVersion: 'affordability-1',
    createdAt: '2026-01-01T00:00:00Z',
    status,
    scenario: { kind: 'purchase', id: 'phone', name: 'телефон', amountKopecks: '12000000', purchaseDate: '2026-01-15', paymentMethods: ['own-funds'], allowLifestyleChanges: false },
    reasons: [
      { code: 'ONE', text: 'Первая причина', sourceIds: [] },
      { code: 'TWO', text: 'Вторая причина', sourceIds: [] },
      { code: 'THREE', text: 'Третья причина', sourceIds: [] },
      { code: 'FOUR', text: 'Четвёртая причина', sourceIds: [] },
    ],
    plan: { kind: 'own-funds', payments: [{ date: '2026-01-15', amountKopecks: '12000000', accountId: 'account-1', purpose: 'purchase' }] },
    alternatives: [],
    metrics: [],
    assumptions: [],
    dataIssues: [],
  };
}

describe('локальные ответы', () => {
  it('начинается с да и сохраняет сумму покупки', () => {
    expect(new ResponseService().format(result('yes'))).toEqual({
      status: 'Да',
      summary: 'Можно купить «телефон» за 120 000,00 ₽ собственными средствами',
      bullets: ['Первая причина', 'Вторая причина', 'Третья причина'],
    });
  });

  it('начинается с нет и ограничивает ответ тремя причинами', () => {
    const response = new ResponseService().format(result('no'));
    expect(response.status).toBe('Нет');
    expect(response.bullets).toHaveLength(3);
    expect(response.bullets.join(' ')).not.toContain('Четвёртая');
  });

  it('сообщает о нехватке данных', () => {
    expect(new ResponseService().format(result('insufficient-data')).status).toBe('Недостаточно данных');
  });
});
