// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import expected from '../fixtures/sanitized/sber-expected.json';
import { extractPdf } from '../../src/adapters/pdfExtractor';
import { parseSberStatement } from '../../src/adapters/sberParser';
import type { PdfLayout, PdfTextItem } from '../../src/adapters/pdfExtractor';

function item(text: string, x: number, y: number): PdfTextItem {
  return { text, x, y, width: text.length * 5 };
}

const pages = [
  {
    pageNumber: 1,
    width: 600,
    height: 842,
    items: [
      item('Выписка по счёту дебетовой карты', 45, 760),
      item('За период 14.11.2026 — 13.12.2026', 45, 740),
      item('Номер счёта', 57, 670),
      item('40817 000 0 0000 0000000', 195, 670),
      item('Остаток на 14.11.2026', 349, 690),
      item('1 000,00', 531, 690),
      item('Пополнение', 349, 680),
      item('5 000,00', 516, 680),
      item('Списание', 349, 670),
      item('2 000,00', 516, 670),
      item('Остаток на 13.12.2026', 349, 660),
      item('4 000,00', 525, 660),
      item('12.12.2026', 45, 493),
      item('07:00', 102, 493),
      item('Оплата товаров и услуг', 152, 493),
      item('2 000,00', 431, 493),
      item('4 000,00', 544, 493),
      item('12.12.2026', 45, 482),
      item('123456', 102, 482),
      item('Покупка. Операция по карте ****0000', 152, 482),
      item('продолжение описания', 152, 470),
      item('Продолжение на следующей странице', 236, 103),
    ],
  },
  {
    pageNumber: 2,
    width: 600,
    height: 842,
    items: [
      item('Выписка по счёту дебетовой карты', 45, 820),
      item('ДАТА ОПЕРАЦИИ (МСК)', 45, 796),
      item('КАТЕГОРИЯ', 152, 796),
      item('14.11.2026', 45, 746),
      item('10:00', 102, 746),
      item('Прочие операции', 152, 746),
      item('+5 000,00', 427, 746),
      item('6 000,00', 525, 746),
      item('14.11.2026', 45, 735),
      item('654321', 102, 735),
      item('Заработная плата. Операция по карте ****0000', 152, 735),
    ],
  },
];

describe('SberPDFParser', () => {
  it('разбирает golden-layout с переносом описания и страниц', () => {
    const statement = parseSberStatement({ pages } as PdfLayout);
    expect(statement.operations).toEqual(expected);
    expect(statement.checks.every((check) => check.status === 'passed')).toBe(true);
    expect(statement.totals.creditKopecks).toBe('500000');
    expect(statement.totals.debitKopecks).toBe('200000');
  });

  it('сообщает о расхождении итогов без изменения операций', () => {
    const altered = structuredClone(pages);
    altered[0]!.items = altered[0]!.items.map((entry) => entry.text === '2 000,00' && entry.x === 516 ? { ...entry, text: '2 100,00' } : entry);
    const statement = parseSberStatement({ pages: altered } as PdfLayout);
    expect(statement.checks.find((check) => check.code === 'totals')?.status).toBe('failed');
    expect(statement.operations).toHaveLength(2);
  });

  it('локально сверяет исходную выписку с независимым pdftotext', async () => {
    const rootPdf = readdirSync(process.cwd()).filter((name) => name.endsWith('.pdf')).map((name) => join(process.cwd(), name));
    const sberPath = rootPdf.find((path) => path.includes('дебетовой'));
    if (!sberPath || !existsSync(sberPath)) return;
    const statement = parseSberStatement(await extractPdf(readFileSync(sberPath), pathToFileURL(`${process.cwd()}/node_modules/pdfjs-dist/standard_fonts/`).href));
    const text = execFileSync('pdftotext', ['-layout', sberPath, '-'], { encoding: 'utf8' });
    const independentCount = (text.match(/\d{2}\.\d{2}\.\d{4}\s+\d{2}:\d{2}/g) ?? []).length;
    expect(statement.operations).toHaveLength(independentCount);
    const credit = statement.operations.reduce((sum, operation) => sum + (BigInt(operation.amountKopecks) > 0n ? BigInt(operation.amountKopecks) : 0n), 0n);
    const debit = statement.operations.reduce((sum, operation) => sum + (BigInt(operation.amountKopecks) < 0n ? -BigInt(operation.amountKopecks) : 0n), 0n);
    expect(credit.toString()).toBe(statement.totals.creditKopecks);
    expect(debit.toString()).toBe(statement.totals.debitKopecks);
  });
});
