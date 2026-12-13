import type { NormalizedOperation } from '../domain/contracts';
import type { ImportCheck } from '../domain/models';
import { PdfWorkerClient } from './pdfWorkerClient';
import { parseRocketStatement } from './rocketParser';
import { parseSberStatement } from './sberParser';

export interface BankStatement {
  bank: 'sber' | 'rocket';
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

export class StatementAnalyzer {
  constructor(private readonly client = new PdfWorkerClient()) {}

  async analyze(data: Uint8Array): Promise<BankStatement> {
    const { layout, template } = await this.client.analyze(data);
    return template === 'sber' ? parseSberStatement(layout) : parseRocketStatement(layout);
  }
}
