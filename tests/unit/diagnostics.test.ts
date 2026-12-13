import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diagnosticRecord, type DiagnosticRecord } from '../../src/application/diagnostics';

describe('обезличенная диагностика и CSP', () => {
  it('сохраняет только технические коды', () => {
    const output = diagnosticRecord({
      code: 'IMPORT_FAILED',
      operation: 'import',
      parserVersion: 'sber-1',
      schemaVersion: '1.0.0',
      description: 'Конфиденциальное описание',
      accountNumber: '40817000000000000000',
      amountKopecks: '123456',
    } as DiagnosticRecord);
    expect(output).toContain('IMPORT_FAILED');
    expect(output).toContain('sber-1');
    expect(output).not.toContain('Конфиденциальное');
    expect(output).not.toContain('40817000000000000000');
    expect(output).not.toContain('123456');
  });

  it('ограничивает сеть и объекты через CSP', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain("connect-src 'self'");
    expect(html).toContain("object-src 'none'");
    expect(html).toContain("worker-src 'self' blob:");
  });
});
