import { describe, expect, it } from 'vitest';
import {
  addMonthsClamped,
  addYearsClamped,
  bankDateTime,
  completeMonth,
  daysBetween,
  scheduleDates,
} from '../../src/domain/calendar';

describe('банковские даты и расписания', () => {
  it('сохраняет локальное банковское время и вычисляет instant по IANA-зоне', () => {
    expect(bankDateTime('2026-12-13', '12:00', 'Europe/Moscow')).toEqual({
      localDate: '2026-12-13',
      localTime: '12:00:00',
      timeZone: 'Europe/Moscow',
      instant: '2026-12-13T09:00:00Z',
    });
    expect(bankDateTime('2026-12-13', '12:00', 'Asia/Yekaterinburg').instant).toBe('2026-12-13T07:00:00Z');
  });

  it('не зависит от часового пояса машины', () => {
    const first = bankDateTime('2026-01-01', '00:30', 'Asia/Tokyo');
    const second = bankDateTime('2026-01-01', '00:30', 'Asia/Tokyo');
    expect(first).toEqual(second);
    expect(first.instant).toBe('2025-12-31T15:30:00Z');
  });

  it('ограничивает дату концом месяца без дрейфа исходного дня', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClamped('2026-01-31', 2)).toBe('2026-03-31');
  });

  it('обрабатывает високосный год', () => {
    expect(addYearsClamped('2024-02-29', 1)).toBe('2025-02-28');
    expect(addYearsClamped('2024-02-29', 4)).toBe('2028-02-29');
  });

  it('строит ежемесячный график и применяет дату окончания', () => {
    expect(scheduleDates({ frequency: 'monthly', startDate: '2026-01-31', endDate: '2026-04-15' }, '2026-01-01', '2026-12-31')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
  });

  it('строит ежегодный и разовый графики', () => {
    expect(scheduleDates({ frequency: 'yearly', startDate: '2024-02-29' }, '2024-01-01', '2026-12-31')).toEqual([
      '2024-02-29',
      '2025-02-28',
      '2026-02-28',
    ]);
    expect(scheduleDates({ frequency: 'once', startDate: '2033-01-15' }, '2026-01-01', '2026-12-31')).toEqual([]);
  });

  it('считает календарные дни и полные месяцы', () => {
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2);
    expect(completeMonth('2026-12-13')).toBe('2026-12');
  });

  it('отклоняет некорректную IANA-зону', () => {
    expect(() => bankDateTime('2026-12-13', '12:00', 'Unknown/Zone')).toThrow();
  });
});
