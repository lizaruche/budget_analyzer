// @vitest-environment node
import { pathToFileURL } from 'node:url';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import layoutFixture from '../fixtures/sanitized/pdf-layout.json';
import {
  detectStatementTemplate,
  extractPdf,
  groupTextLines,
  splitPageRegions,
  type PdfLayout,
} from '../../src/adapters/pdfExtractor';
import { PdfWorkerClient } from '../../src/adapters/pdfWorkerClient';

describe('PDF layout', () => {
  it('определяет шаблон и отделяет header/body/footer на каждой странице', () => {
    const layout = layoutFixture as PdfLayout;
    expect(detectStatementTemplate(layout)).toBe('sber');
    const regions = splitPageRegions(layout.pages[0]!);
    expect(regions.header.map((item) => item.text)).toContain('sberbank.ru');
    expect(regions.body.map((item) => item.text)).toContain('Расшифровка операций');
    expect(regions.footer.map((item) => item.text)).toContain('Продолжение на следующей странице');
    expect(layout.pages).toHaveLength(2);
  });

  it('группирует фрагменты строк по координатам', () => {
    const lines = groupTextLines([
      { text: 'Сумма', x: 200, y: 100, width: 50 },
      { text: 'Операция', x: 20, y: 101, width: 80 },
      { text: 'Детали', x: 20, y: 80, width: 60 },
    ]);
    expect(lines[0]?.text).toBe('Операция Сумма');
    expect(lines[1]?.text).toBe('Детали');
  });

  it('извлекает текстовый слой из многостраничного PDF', async () => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    for (const text of ['First page body', 'Second page body']) {
      const page = document.addPage([600, 800]);
      page.drawText(text, { x: 30, y: 700, size: 12, font });
    }
    const layout = await extractPdf(await document.save(), pathToFileURL(`${process.cwd()}/node_modules/pdfjs-dist/standard_fonts/`).href);
    expect(layout.pages).toHaveLength(2);
    expect(layout.pages[0]?.items.some((item) => item.text.includes('First page body'))).toBe(true);
    expect(layout.pages[1]?.items.some((item) => item.text.includes('Second page body'))).toBe(true);
  });

  it('отклоняет PDF без текстового слоя', async () => {
    const document = await PDFDocument.create();
    document.addPage([600, 800]);
    const layout = await extractPdf(await document.save(), pathToFileURL(`${process.cwd()}/node_modules/pdfjs-dist/standard_fonts/`).href);
    expect(() => detectStatementTemplate(layout)).toThrow('PDF_NO_TEXT_LAYER');
  });

  it('pdf.js worker не блокирует цикл событий UI', async () => {
    const client = new PdfWorkerClient(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 5));
      throw new Error('EXPECTED_TEST_END');
    });
    const pending = client.analyze(new Uint8Array(8));
    let timerCompleted = false;
    await new Promise<void>((resolve) => setTimeout(() => {
      timerCompleted = true;
      resolve();
    }, 0));
    expect(timerCompleted).toBe(true);
    await expect(pending).rejects.toThrow('EXPECTED_TEST_END');
  });
});
