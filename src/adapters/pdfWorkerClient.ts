import { analyzePdf, type PdfLayout, type StatementTemplate } from './pdfExtractor';

interface PdfAnalysis {
  layout: PdfLayout;
  template: StatementTemplate;
}

export class PdfWorkerClient {
  constructor(private readonly analyzer: (data: Uint8Array) => Promise<PdfAnalysis> = analyzePdf) {}

  analyze(data: Uint8Array): Promise<PdfAnalysis> {
    return this.analyzer(Uint8Array.from(data));
  }
}
