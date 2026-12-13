// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import expected from '../fixtures/sanitized/rocket-expected.json';
import { extractPdf, type PdfLayout, type PdfTextItem } from '../../src/adapters/pdfExtractor';
import { parseRocketStatement } from '../../src/adapters/rocketParser';

function item(text: string, x: number, y: number): PdfTextItem {
  return { text, x, y, width: text.length * 5 };
}

const pages = [
  {
    pageNumber: 1,
    width: 600,
    height: 842,
    items: [
      item('ВЫПИСКА ПО СЧЕТУ', 28, 800),
      item('С 01.12.2026 ПО 02.12.2026', 28, 780),
      item('ДЕБЕТОВАЯ КАРТА РОКЕТ 40817000000000000000 RUR', 28, 710),
      item('ВХОДЯЩИЙ ОСТАТОК', 30, 670),
      item('ПОСТУПЛЕНИЯ', 233, 670),
      item('1 000,00 RUR', 30, 655),
      item('5 000,00 RUR', 233, 655),
      item('ИСХОДЯЩИЙ ОСТАТОК', 30, 630),
      item('РАСХОДЫ', 233, 630),
      item('4 000,00 RUR', 30, 610),
      item('2 000,00 RUR', 233, 610),
      item('02 ДЕКАБРЯ 2026', 42, 556),
      item('ПЛАТЕЖ АВТОРИЗАЦИЯ №12902003148,02.12.2026 17:53,2200********0000,', 154, 315),
      item('17:53', 42, 310),
      item('73526429103', 83, 310),
      item('-2 000,00', 498, 310),
      item('RUR', 541, 310),
      item('2000RUR,PERM,MCC 5812,1\\RU\\PERM\\TEST SHOP\\ 1\\', 154, 305),
      item('ВСЕГО ПОСТУПЛЕНИЙ:', 414, 193),
      item('0,00 RUR', 502, 193),
      item('ВСЕГО РАСХОДОВ:', 423, 176),
      item('2 000,00 RUR', 498, 176),
    ],
  },
  {
    pageNumber: 2,
    width: 600,
    height: 842,
    items: [
      item('ВЫПИСКА ПО СЧЕТУ', 28, 800),
      item('С 01.12.2026 ПО 02.12.2026', 28, 780),
      item('01 ДЕКАБРЯ 2026', 42, 556),
      item('ЗАЧИСЛЕНИЕ ПЕРЕВОДА ДЕНЕЖНЫХ СРЕДСТВ/СБП/2026-12-01', 154, 504),
      item('08:03:27/TEST СЧЕТ', 154, 494),
      item('08:03', 42, 489),
      item('73518022532', 83, 489),
      item('+5 000,00', 498, 489),
      item('RUR', 541, 489),
      item('КОРРЕСПОНДЕНТА 30233 810 3 0000 0000000', 154, 484),
      item('ВСЕГО ПОСТУПЛЕНИЙ:', 414, 193),
      item('5 000,00 RUR', 502, 193),
      item('ВСЕГО РАСХОДОВ:', 423, 176),
      item('0,00 RUR', 498, 176),
    ],
  },
];

describe('RocketPDFParser', () => {
  it('разбирает golden-layout с MCC, авторизацией и переходом страниц', () => {
    const statement = parseRocketStatement({ pages } as PdfLayout);
    expect(statement.operations).toEqual(expected);
    expect(statement.checks.every((check) => check.status === 'passed')).toBe(true);
  });

  it('локально сверяет исходную 18-страничную выписку с pdftotext', async () => {
    const path = join(process.cwd(), 'Документ.pdf');
    if (!existsSync(path)) return;
    const statement = parseRocketStatement(await extractPdf(readFileSync(path), pathToFileURL(`${process.cwd()}/node_modules/pdfjs-dist/standard_fonts/`).href));
    const text = execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' });
    const independentCount = (text.match(/^\s*\d{2}:\d{2}\s+\d{11}\s+/gm) ?? []).length;
    expect(statement.operations).toHaveLength(independentCount);
    const credit = statement.operations.reduce((sum, operation) => sum + (BigInt(operation.amountKopecks) > 0n ? BigInt(operation.amountKopecks) : 0n), 0n);
    const debit = statement.operations.reduce((sum, operation) => sum + (BigInt(operation.amountKopecks) < 0n ? -BigInt(operation.amountKopecks) : 0n), 0n);
    expect(credit.toString()).toBe(statement.totals.creditKopecks);
    expect(debit.toString()).toBe(statement.totals.debitKopecks);
    expect(statement.checks.every((check) => check.status === 'passed')).toBe(true);
  });
});
