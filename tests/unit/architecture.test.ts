import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const domainRoot = join(process.cwd(), 'src/domain');
const bannedImports = /^(?:react(?:-dom)?|dexie|pdfjs-dist)(?:\/|$)/;
const bannedGlobals = /\b(?:window|document|navigator|localStorage|indexedDB|fetch|XMLHttpRequest)\b/;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('границы домена', () => {
  it('не допускает UI, браузерные, storage, PDF и сетевые зависимости', () => {
    const files = sourceFiles(domainRoot);
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const imports = [...source.matchAll(/(?:from\s*|import\s*\()\s*['"]([^'"]+)['"]/g)].map((match) => match[1] ?? '');
      expect(imports.filter((name) => bannedImports.test(name)), file).toEqual([]);
      expect(bannedGlobals.test(source), file).toBe(false);
    }
  });
});
