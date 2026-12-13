import { Temporal } from '@js-temporal/polyfill';

export interface BankDateTime {
  localDate: string;
  localTime: string;
  timeZone: string;
  instant: string;
}

export interface Schedule {
  frequency: 'once' | 'monthly' | 'yearly';
  startDate: string;
  endDate?: string;
}

export function plainDate(value: string): Temporal.PlainDate {
  return Temporal.PlainDate.from(value);
}

export function bankDateTime(localDate: string, localTime: string, timeZone: string): BankDateTime {
  const date = plainDate(localDate);
  const time = Temporal.PlainTime.from(localTime);
  const zoned = date.toZonedDateTime({ timeZone, plainTime: time });
  return { localDate: date.toString(), localTime: time.toString(), timeZone, instant: zoned.toInstant().toString() };
}

export function addDays(value: string, days: number): string {
  return plainDate(value).add({ days }).toString();
}

export function compareDates(left: string, right: string): number {
  return Temporal.PlainDate.compare(plainDate(left), plainDate(right));
}

export function daysBetween(start: string, end: string): number {
  return plainDate(start).until(plainDate(end), { largestUnit: 'days' }).days;
}

export function addMonthsClamped(value: string, months: number): string {
  const start = plainDate(value);
  const yearMonth = Temporal.PlainYearMonth.from(start).add({ months });
  return yearMonth.toPlainDate({ day: Math.min(start.day, yearMonth.daysInMonth) }).toString();
}

export function addYearsClamped(value: string, years: number): string {
  return plainDate(value).add({ years }, { overflow: 'constrain' }).toString();
}

export function scheduleDates(schedule: Schedule, from: string, to: string): string[] {
  if (compareDates(from, to) > 0) throw new RangeError('Начало диапазона позже конца');
  const end = schedule.endDate && compareDates(schedule.endDate, to) < 0 ? schedule.endDate : to;
  if (schedule.frequency === 'once') {
    return compareDates(schedule.startDate, from) >= 0 && compareDates(schedule.startDate, end) <= 0 ? [schedule.startDate] : [];
  }

  const dates: string[] = [];
  for (let index = 0; index < 1_000; index += 1) {
    const value = schedule.frequency === 'monthly'
      ? addMonthsClamped(schedule.startDate, index)
      : addYearsClamped(schedule.startDate, index);
    if (compareDates(value, end) > 0) break;
    if (compareDates(value, from) >= 0) dates.push(value);
  }
  return dates;
}

export function completeMonth(value: string): string {
  return Temporal.PlainYearMonth.from(plainDate(value)).toString();
}

export function monthStart(month: string): string {
  return Temporal.PlainYearMonth.from(month).toPlainDate({ day: 1 }).toString();
}

export function monthEnd(month: string): string {
  const yearMonth = Temporal.PlainYearMonth.from(month);
  return yearMonth.toPlainDate({ day: yearMonth.daysInMonth }).toString();
}
