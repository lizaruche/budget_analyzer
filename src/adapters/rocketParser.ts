import type { NormalizedOperation } from '../domain/contracts';
import type { ImportCheck } from '../domain/models';
import { kopecks, parseRubles, serializeMoney } from '../domain/money';
import { groupTextLines, type PdfLayout, type PdfTextLine } from './pdfExtractor';

interface StatementLine extends PdfTextLine {
  pageNumber: number;
}

export interface RocketStatement {
  bank: 'rocket';
  accountNumber: string;
  periodStart: string;
  periodEnd: string;
  operations: NormalizedOperation[];
  totals: {
    openingBalanceKopecks: string;
    closingBalanceKopecks: string;
    creditKopecks: string;
    debitKopecks: string;
  };
  checks: ImportCheck[];
}

const PARSER_VERSION = 'rocket-1';
const MONTHS: Record<string, string> = {
  ЯНВАРЯ: '01', ФЕВРАЛЯ: '02', МАРТА: '03', АПРЕЛЯ: '04', МАЯ: '05', ИЮНЯ: '06',
  ИЮЛЯ: '07', АВГУСТА: '08', СЕНТЯБРЯ: '09', ОКТЯБРЯ: '10', НОЯБРЯ: '11', ДЕКАБРЯ: '12',
};

function isoDate(value: string): string {
  const [day, month, year] = value.split('.');
  return `${year}-${month}-${day}`;
}

function operationParts(line: StatementLine) {
  const time = line.items.find((item) => item.x < 60 && /^\d{2}:\d{2}$/.test(item.text));
  const code = line.items.find((item) => item.x >= 60 && item.x < 145 && /^\d{11}$/.test(item.text));
  return time && code ? { time: time.text, code: code.text } : undefined;
}

function description(line: StatementLine): string {
  return line.items.filter((item) => item.x >= 145 && item.x < 480 && !/^(?:ОПИСАНИЕ|СУММА)$/.test(item.text)).map((item) => item.text).join(' ');
}

function dayFromLine(line: StatementLine): string | undefined {
  const match = line.items.find((item) => item.x < 60)?.text.match(/^(\d{2}) ([А-ЯЁ]+) (\d{4})$/);
  return match ? `${match[3]}-${MONTHS[match[2]!]}-${match[1]}` : undefined;
}

function moneyValues(line: StatementLine): string[] {
  return (line.text.match(/[+-]?[\d ]+,\d{2}/g) ?? []).map((value) => serializeMoney(parseRubles(value.replace('+', ''))));
}

function summaryValues(source: StatementLine[], label: string): string[] {
  const index = source.findIndex((line) => line.text.includes(label));
  if (index < 0 || !source[index + 1]) throw new Error('ROCKET_TOTALS_MISSING');
  const values = moneyValues(source[index + 1]!);
  if (values.length < 2) throw new Error('ROCKET_TOTALS_MISSING');
  return values;
}

export function parseRocketStatement(layout: PdfLayout): RocketStatement {
  const source = layout.pages.flatMap((page) => groupTextLines(page.items).map((line) => ({ ...line, pageNumber: page.pageNumber })));
  const allText = source.map((line) => line.text).join('\n');
  const period = allText.match(/С\s+(\d{2}\.\d{2}\.\d{4})\s+ПО\s+(\d{2}\.\d{2}\.\d{4})/);
  const account = allText.match(/ДЕБЕТОВАЯ КАРТА РОКЕТ\s+(\d{20})\s+RUR/);
  if (!period || !account) throw new Error('ROCKET_STRUCTURE_UNSUPPORTED');
  const [opening] = summaryValues(source, 'ВХОДЯЩИЙ ОСТАТОК');
  const [, credit] = summaryValues(source, 'ВХОДЯЩИЙ ОСТАТОК');
  const [closing] = summaryValues(source, 'ИСХОДЯЩИЙ ОСТАТОК');
  const [, debit] = summaryValues(source, 'ИСХОДЯЩИЙ ОСТАТОК');
  if (!opening || !closing || !credit || !debit) throw new Error('ROCKET_TOTALS_MISSING');

  const operations: NormalizedOperation[] = [];
  let currentDate: string | undefined;
  for (let index = 0; index < source.length; index += 1) {
    const line = source[index]!;
    currentDate = dayFromLine(line) ?? currentDate;
    const operation = operationParts(line);
    if (!operation) continue;
    if (!currentDate) throw new Error('ROCKET_OPERATION_DATE_MISSING');

    const before: string[] = [];
    for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
      const candidate = source[cursor]!;
      if (operationParts(candidate) || dayFromLine(candidate) || /ВСЕГО|ВРЕМЯ|БАЛАНС НА НАЧАЛО ДНЯ/.test(candidate.text)) break;
      if (source[cursor + 1]!.y - candidate.y > 20) break;
      const text = description(candidate);
      if (!text) break;
      before.unshift(text);
    }
    const after: string[] = [];
    for (let cursor = index + 1; cursor < source.length; cursor += 1) {
      const candidate = source[cursor]!;
      if (operationParts(candidate) || dayFromLine(candidate) || /ВСЕГО|СТРАНИЦА|ВЫПИСКА|ДАТА ВЫДАЧИ/.test(candidate.text)) break;
      if (candidate.y - source[cursor - 1]!.y > 20) break;
      const text = description(candidate);
      if (!text) break;
      after.push(text);
    }
    const fullDescription = [...before, description(line), ...after].filter(Boolean).join(' ');
    const amountText = line.items.filter((item) => item.x >= 480).map((item) => item.text).join(' ').match(/[+-]?[\d ]+,\d{2}/)?.[0];
    if (!amountText || !fullDescription) throw new Error('ROCKET_OPERATION_COLUMNS_MISSING');
    const authorizationCode = fullDescription.match(/АВТОРИЗАЦИЯ\s+№(\d+)/)?.[1];
    const mcc = fullDescription.match(/MCC\s*(\d{4})/)?.[1];
    const segments = fullDescription.split('\\').map((segment) => segment.trim());
    const countryIndex = segments.findIndex((segment) => /^[A-Z]{2}$/.test(segment));
    const merchant = countryIndex >= 0 ? segments[countryIndex + 2] : undefined;
    operations.push({
      schemaVersion: '1.0.0',
      bank: 'rocket',
      accountNumber: account[1]!,
      bookedDate: currentDate,
      bookedTime: `${operation.time}:00`,
      timeZone: 'Europe/Moscow',
      amountKopecks: serializeMoney(kopecks(parseRubles(amountText))),
      description: fullDescription,
      bankOperationId: operation.code,
      ...(authorizationCode ? { authorizationCode } : {}),
      parserVersion: PARSER_VERSION,
      sourcePage: line.pageNumber,
      ...(mcc ? { mcc } : {}),
      ...(merchant ? { merchant } : {}),
    });
  }
  if (!operations.length) throw new Error('ROCKET_OPERATIONS_MISSING');

  const creditSum = operations.reduce((sum, operation) => sum + (BigInt(operation.amountKopecks) > 0n ? BigInt(operation.amountKopecks) : 0n), 0n);
  const debitSum = operations.reduce((sum, operation) => sum + (BigInt(operation.amountKopecks) < 0n ? -BigInt(operation.amountKopecks) : 0n), 0n);
  let dailyTotalsMatch = true;
  currentDate = undefined;
  for (const line of source) {
    currentDate = dayFromLine(line) ?? currentDate;
    if (!currentDate || !/ВСЕГО ПОСТУПЛЕНИЙ|ВСЕГО РАСХОДОВ/.test(line.text)) continue;
    const expected = moneyValues(line)[0];
    const actual = operations.filter((operation) => operation.bookedDate === currentDate).reduce((sum, operation) => {
      const positive = line.text.includes('ПОСТУПЛЕНИЙ');
      const amount = BigInt(operation.amountKopecks);
      return sum + (positive ? (amount > 0n ? amount : 0n) : (amount < 0n ? -amount : 0n));
    }, 0n);
    if (expected !== actual.toString()) dailyTotalsMatch = false;
  }
  const expectedClosing = BigInt(opening) + creditSum - debitSum;
  const checks: ImportCheck[] = [
    { code: 'totals', status: creditSum === BigInt(credit) && debitSum === BigInt(debit) && dailyTotalsMatch ? 'passed' : 'failed' },
    { code: 'balances', status: expectedClosing === BigInt(closing) ? 'passed' : 'failed' },
    { code: 'structure', status: 'passed' },
  ];

  return {
    bank: 'rocket',
    accountNumber: account[1]!,
    periodStart: isoDate(period[1]!),
    periodEnd: isoDate(period[2]!),
    operations,
    totals: {
      openingBalanceKopecks: opening,
      closingBalanceKopecks: closing,
      creditKopecks: credit,
      debitKopecks: debit,
    },
    checks,
  };
}
