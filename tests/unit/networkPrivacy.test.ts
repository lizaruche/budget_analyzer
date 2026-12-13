import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
  });
}

describe('отсутствие внешних AI-интеграций', () => {
  it('не содержит LLM endpoints, AI keys и секретов в исходниках', () => {
    const source = files(join(process.cwd(), 'src')).map((file) => readFileSync(file, 'utf8')).join('\n');
    expect(source).not.toMatch(/gigachat|api\.openai|anthropic|openrouter|generativelanguage|llm\.api/i);
    expect(source).not.toMatch(/(?:AI|OPENAI|GIGACHAT)_(?:API_)?(?:KEY|TOKEN|SECRET)/i);
    expect(source).not.toMatch(/VITE_[A-Z0-9_]*(?:KEY|TOKEN|SECRET)/i);
  });
});
