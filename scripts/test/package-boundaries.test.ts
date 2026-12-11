// Enforces the package dependency direction described in
// docs/ARCHITECTURE.md "Package boundaries". Every import in
// packages/*/src and server/src is resolved to the package it lands in;
// an import that crosses into a package not listed below fails the test.
// If you need a new edge, change ALLOWED and the doc in the same PR and
// say why in the description.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');

const ALLOWED: Record<string, string[]> = {
  sim: [],
  audio: [],
  net: [],
  content: ['sim'],
  input: ['sim'],
  render: ['sim', 'content'],
  app: ['sim', 'content', 'render', 'input', 'net', 'audio'],
  server: ['sim', 'content', 'net'],
};

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|mjs|js)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function packageOf(absPath: string): string | null {
  const parts = path.relative(ROOT, absPath).split(path.sep);
  if (parts[0] === 'packages') return parts[1] ?? null;
  if (parts[0] === 'server') return 'server';
  return null;
}

function importedPackage(fromFile: string, specifier: string): string | null {
  if (specifier.startsWith('@bash-fighter/')) return specifier.split('/')[1] ?? null;
  if (specifier.startsWith('.')) return packageOf(path.resolve(path.dirname(fromFile), specifier));
  return null;
}

const IMPORT_RE = /(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g;

test('imports follow the package dependency direction', () => {
  const roots = [...Object.keys(ALLOWED).filter((p) => p !== 'server').map((p) => path.join(ROOT, 'packages', p, 'src')), path.join(ROOT, 'server', 'src')];
  const violations: string[] = [];
  let checked = 0;
  for (const dir of roots) {
    for (const file of sourceFiles(dir)) {
      const from = packageOf(file)!;
      for (const match of fs.readFileSync(file, 'utf8').matchAll(IMPORT_RE)) {
        const target = importedPackage(file, match[1]!);
        if (!target || target === from) continue;
        checked++;
        if (!ALLOWED[from]!.includes(target)) {
          violations.push(`${path.relative(ROOT, file)} imports ${target} via '${match[1]}'`);
        }
      }
    }
  }
  assert.ok(checked > 50, `expected to find cross-package imports, found ${checked}`);
  assert.deepEqual(violations, [], `Disallowed cross-package imports (see docs/ARCHITECTURE.md):\n${violations.join('\n')}`);
});

test('every package directory is covered by the boundary map', () => {
  const dirs = fs.readdirSync(path.join(ROOT, 'packages')).filter((d) => fs.existsSync(path.join(ROOT, 'packages', d, 'src')));
  assert.deepEqual(dirs.filter((d) => !(d in ALLOWED)), []);
});
