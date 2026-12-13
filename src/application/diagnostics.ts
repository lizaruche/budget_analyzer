export interface DiagnosticRecord {
  code: string;
  operation: 'import' | 'analysis' | 'backup' | 'storage' | 'update';
  parserVersion?: string;
  schemaVersion?: string;
}

export function diagnosticRecord(input: DiagnosticRecord): string {
  const code = /^[A-Z0-9_-]{1,80}$/.test(input.code) ? input.code : 'UNKNOWN_ERROR';
  return JSON.stringify({
    code,
    operation: input.operation,
    ...(input.parserVersion ? { parserVersion: input.parserVersion.slice(0, 40) } : {}),
    ...(input.schemaVersion ? { schemaVersion: input.schemaVersion.slice(0, 20) } : {}),
  });
}
