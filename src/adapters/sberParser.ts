import type { NormalizedOperation } from '../domain/contracts';
import { compareDates } from '../domain/calendar';
import type { ImportCheck } from '../domain/models';
import { kopecks, serializeMoney, parseRubles } from '../domain/money';
import { groupTextLines, type PdfLayout, type PdfTextItem, type PdfTextLine } from './pdfExtractor';

interface StatementLine extends PdfTextLine {
  pageNumber: number;
}

export interface SberStatement {
  bank: 'sber';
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

const PARSER_VERSION = 'sber-1';
const DATE_PATTERN = /^\d{2}\.\d{2}\.\d{4}$/;

function isoDate(value: string): string {
  const [day, month, year] = value.split('.');
  return `${year}-${month}-${day}`;
}

function lines(layout: PdfLayout): StatementLine[] {
  return layout.pages.flatMap((page) => groupTextLines(page.items).map((line) => ({ ...line, pageNumber: page.pageNumber })));
}

function isItemBetween(item: PdfTextItem, minimum: number, maximum: number): boolean {
  return item.x >= minimum && item.x < maximum;
}

function amountAfter(label: string, source: string): string | undefined {
  const match = source.match(new RegExp(`${label}\\s+(\\+?[\\d ]+,\\d{2})`));
  return match?.[1];
}

function parseStatementLines(source: StatementLine[]): SberStatement {
  const allText = source.map((line) => line.text).join('\n');
  const period = allText.match(/За период\s+(\d{2}\.\d{2}\.\d{4})\s+—\s+(\d{2}\.\d{2}\.\d{4})/);
  const account = allText.match(/Номер счёта\s+([\d ]{20,})/);
  if (!period || !account) throw new Error('SBER_STRUCTURE_UNSUPPORTED');
  const periodStart = isoDate(period[1]!);
  const periodEnd = isoDate(period[2]!);
  const openingLine = source.find((line) => line.text.includes(`Остаток на ${period[1]}`));
  const closingLine = source.find((line) => line.text.includes(`Остаток на ${period[2]}`));
  const opening = openingLine && amountAfter(`Остаток на ${period[1]}`, openingLine.text);
  const closing = closingLine && amountAfter(`Остаток на ${period[2]}`, closingLine.text);
  const creditLine = source.find((line) => line.text.includes('Пополнение'));
  const debitLine = source.find((line) => line.text.includes('Списание'));
  const credit = creditLine && amountAfter('Пополнение', creditLine.text);
  const debit = debitLine && amountAfter('Списание', debitLine.text);
  if (!opening || !closing || !credit || !debit) throw new Error('SBER_TOTALS_MISSING');

  const operations: NormalizedOperation[] = [];
  for (let index = 0; index < source.length; index += 1) {
    const line = source[index]!;
    const dateItem = line.items.find((item) => item.x < 80 && DATE_PATTERN.test(item.text));
    const timeItem = line.items.find((item) => isItemBetween(item, 80, 145) && /^\d{2}:\d{2}$/.test(item.text));
    if (!dateItem || !timeItem) continue;
    const codeLine = source[index + 1];
    const codeItem = codeLine?.items.find((item) => isItemBetween(item, 80, 145) && /^\d{6}$/.test(item.text));
    if (!codeLine || codeLine.pageNumber !== line.pageNumber || !codeItem) throw new Error('SBER_OPERATION_CODE_MISSING');

    const category = line.items.filter((item) => isItemBetween(item, 145, 360)).map((item) => item.text).join(' ');
    const amounts = line.items.filter((item) => item.x >= 360 && /^\+?[\d ]+,\d{2}$/.test(item.text)).sort((left, right) => left.x - right.x);
    if (!category || amounts.length < 2) throw new Error('SBER_OPERATION_COLUMNS_MISSING');
    const descriptionParts = [codeLine.items.filter((item) => item.x >= 145).map((item) => item.text).join(' ')];
    let continuation = index + 2;
    while (continuation < source.length) {
      const candidate = source[continuation]!;
      if (candidate.items.some((item) => item.x < 80 && DATE_PATTERN.test(item.text))) break;
      const parts = candidate.items.filter((item) => isItemBetween(item, 145, 360)
        && !/^(?:КАТЕГОРИЯ|Описание операции)$/.test(item.text)
        && !/Продолжение на следующей странице|Страница \d+ из \d+/.test(candidate.text));
      if (parts.length) descriptionParts.push(parts.map((item) => item.text).join(' '));
      continuation += 1;
    }

    const rawAmount = amounts[0]!.text;
    const parsedAmount = parseRubles(rawAmount.replace('+', ''));
    const signedAmount = rawAmount.startsWith('+') ? parsedAmount : -parsedAmount;
    operations.push({
      schemaVersion: '1.0.0',
      bank: 'sber',
      accountNumber: account[1]!.replace(/\s/g, ''),
      bookedDate: isoDate(dateItem.text),
      bookedTime: `${timeItem.text}:00`,
      timeZone: 'Europe/Moscow',
      amountKopecks: serializeMoney(kopecks(signedAmount)),
      description: descriptionParts.filter(Boolean).join(' '),
      authorizationCode: codeItem.text,
      balanceAfterKopecks: serializeMoney(parseRubles(amounts[1]!.text)),
      parserVersion: PARSER_VERSION,
      sourcePage: line.pageNumber,
      category,
    });
    index = continuation - 1;
  }
  if (!operations.length) throw new Error('SBER_OPERATIONS_MISSING');

  const creditSum = operations.reduce((sum, operation) => sum + (BigInt(operation.amountKopecks) > 0n ? BigInt(operation.amountKopecks) : 0n), 0n);
  const debitSum = operations.reduce((sum, operation) => sum + (BigInt(operation.amountKopecks) < 0n ? -BigInt(operation.amountKopecks) : 0n), 0n);
  const openingKopecks = BigInt(parseRubles(opening));
  const closingKopecks = BigInt(parseRubles(closing));
  const expectedClosing = openingKopecks + creditSum - debitSum;
  const checks: ImportCheck[] = [
    { code: 'totals', status: creditSum === BigInt(parseRubles(credit)) && debitSum === BigInt(parseRubles(debit)) ? 'passed' : 'failed' },
    { code: 'balances', status: expectedClosing === closingKopecks ? 'passed' : 'failed' },
    { code: 'structure', status: 'passed' },
  ];
  if (compareDates(periodStart, periodEnd) > 0) throw new Error('SBER_PERIOD_INVALID');

  return {
    bank: 'sber',
    accountNumber: account[1]!.replace(/\s/g, ''),
    periodStart,
    periodEnd,
    operations,
    totals: {
      openingBalanceKopecks: serializeMoney(parseRubles(opening)),
      closingBalanceKopecks: serializeMoney(parseRubles(closing)),
      creditKopecks: serializeMoney(parseRubles(credit)),
      debitKopecks: serializeMoney(parseRubles(debit)),
    },
    checks,
  };
}

export function parseSberStatement(layout: PdfLayout): SberStatement {
  return parseStatementLines(lines(layout));
}
