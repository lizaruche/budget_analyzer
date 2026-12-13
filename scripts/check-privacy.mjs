import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const ignoredRules = ['/*.pdf', '/tests/fixtures/private/*', '**/*.private.pdf', '**/*.private.json'];
const gitignore = readFileSync(join(root, '.gitignore'), 'utf8');
for (const rule of ignoredRules) {
  if (!gitignore.split('\n').includes(rule)) throw new Error(`Отсутствует правило ${rule}`);
}

function files(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return files(path);
    return entry.isFile() ? [path] : [];
  });
}

const privatePdfs = files(root).filter((path) => relative(root, path).split('/').length === 1 && path.endsWith('.pdf'));
const hashes = new Map(privatePdfs.map((path) => [createHash('sha256').update(readFileSync(path)).digest('hex'), path]));
const checkedRoots = ['src', 'public', 'tests/fixtures/sanitized', 'dist'].map((path) => join(root, path));
const violations = [];

for (const directory of checkedRoots) {
  for (const path of files(directory)) {
    const hash = createHash('sha256').update(readFileSync(path)).digest('hex');
    if (hashes.has(hash)) violations.push(`${relative(root, path)} совпадает с приватным PDF`);
    if (directory.endsWith('dist') && path.endsWith('.pdf')) violations.push(`${relative(root, path)} попал в static build`);
  }
}

for (const path of [...files(join(root, 'src')), ...files(join(root, 'tests/unit')), ...files(join(root, 'tests/e2e'))]) {
  if (/\.[cm]?[jt]sx?$/.test(path) && readFileSync(path, 'utf8').includes('fixtures/private')) {
    violations.push(`${relative(root, path)} ссылается на приватные фикстуры`);
  }
}

if (violations.length) throw new Error(violations.join('\n'));
console.log(`Проверка приватности пройдена: ${privatePdfs.length} исходных PDF исключены из сборки и тестовых наборов.`);
