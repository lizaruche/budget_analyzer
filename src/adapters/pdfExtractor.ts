import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';

if (typeof window !== 'undefined') {
  GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
}

export interface PdfTextItem {
  text: string;
  x: number;
  y: number;
  width: number;
}

export interface PdfTextLine extends PdfTextItem {
  items: PdfTextItem[];
}

export interface PdfPageLayout {
  pageNumber: number;
  width: number;
  height: number;
  items: PdfTextItem[];
}

export interface PdfLayout {
  pages: PdfPageLayout[];
}

export interface PageRegions {
  header: PdfTextItem[];
  body: PdfTextItem[];
  footer: PdfTextItem[];
}

export type StatementTemplate = 'sber' | 'rocket';

export async function extractPdf(data: Uint8Array, standardFontDataUrl = `${import.meta.env?.BASE_URL ?? '/'}pdfjs-standard-fonts/`): Promise<PdfLayout> {
  const loadingTask = getDocument({ data: Uint8Array.from(data), standardFontDataUrl });
  const document = await loadingTask.promise;
  const pages: PdfPageLayout[] = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = content.items.flatMap((item): PdfTextItem[] => {
      if (!('str' in item) || !item.str.trim()) return [];
      const text = item as TextItem;
      return [{ text: text.str, x: text.transform[4], y: text.transform[5], width: text.width }];
    });
    pages.push({ pageNumber, width: viewport.width, height: viewport.height, items });
  }
  await loadingTask.destroy();
  return { pages };
}

export function detectStatementTemplate(layout: PdfLayout): StatementTemplate {
  const text = layout.pages.flatMap((page) => page.items.map((item) => item.text)).join(' ');
  if (!text.trim()) throw new Error('PDF_NO_TEXT_LAYER');
  if (/Выписка по счёту дебетовой карты/i.test(text) && /sberbank|Сбербанк/i.test(text)) return 'sber';
  if (/ВЫПИСКА ПО СЧЕТУ/i.test(text) && /ДЕБЕТОВАЯ КАРТА РОКЕТ/i.test(text)) return 'rocket';
  throw new Error('PDF_TEMPLATE_UNSUPPORTED');
}

export function splitPageRegions(page: PdfPageLayout): PageRegions {
  return {
    header: page.items.filter((item) => item.y >= page.height * 0.88),
    body: page.items.filter((item) => item.y < page.height * 0.88 && item.y > page.height * 0.08),
    footer: page.items.filter((item) => item.y <= page.height * 0.08),
  };
}

export function groupTextLines(items: PdfTextItem[], tolerance = 3): PdfTextLine[] {
  const sorted = [...items].sort((left, right) => right.y - left.y || left.x - right.x);
  const lines: PdfTextLine[] = [];
  for (const item of sorted) {
    const line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= tolerance);
    if (line) {
      line.items.push(item);
      line.items.sort((left, right) => left.x - right.x);
      line.text = line.items.map((part) => part.text).join(' ');
    } else {
      lines.push({ ...item, items: [item] });
    }
  }
  return lines;
}

export async function analyzePdf(data: Uint8Array): Promise<{ layout: PdfLayout; template: StatementTemplate }> {
  const layout = await extractPdf(data);
  return { layout, template: detectStatementTemplate(layout) };
}
