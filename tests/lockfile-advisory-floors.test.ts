// Every version of an advised package that a committed lockfile resolves must
// be at or above the first patched version. This reads what actually resolved:
// a range in a manifest says nothing about the lockfile until an install
// re-resolves it.
//
// Floors come from this repo's Dependabot alerts issue. Add a row when a bump
// clears another alert. A row `[from, floor]` checks only versions at or above
// `from`, for an advisory that covers one release line and leaves older ones.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type Line = [from: string, floor: string];

const FLOORS: Record<string, Line> = {
  // 2 high runtime alerts (98 root, 99 fixture), GHSA-wp8c-jm64-5g84:
  // >=7.0.0 <8.1.1. Reached through @astrojs/markdown-remark's rehype-raw ->
  // hast-util-raw 9.1.0 and hast-util-from-html 2.0.3, both asking ^7;
  // hast-util-raw 9.2 and hast-util-from-html 2.1 ask ^8 (diagrammo/diagrammo#3387).
  parse5: ['7.0.0', '8.1.1'],
};

// The fixture has its own lockfile, and Dependabot alerts on it separately.
const LOCKFILES = ['pnpm-lock.yaml', 'tests/fixture/pnpm-lock.yaml'];

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Every version a lockfile's `packages:` keys resolve for `name`. */
function resolvedVersions(lockfile: string, name: string): string[] {
  const escaped = name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const key = new RegExp(`^  '?${escaped}@(\\d+\\.\\d+\\.\\d+)[^:]*'?:`, 'gm');
  return [...new Set([...lockfile.matchAll(key)].map((m) => m[1]))];
}

function atLeast(version: string, floor: string): boolean {
  const a = version.split('.').map(Number);
  const b = floor.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return true;
}

describe('lockfile advisory floors', () => {
  for (const file of LOCKFILES) {
    const lockfile = readFileSync(resolve(root, file), 'utf8');
    for (const [name, [from, floor]] of Object.entries(FLOORS)) {
      it(`${file}: ${name} >=${from} resolves at or above ${floor}`, () => {
        const advised = resolvedVersions(lockfile, name).filter((v) =>
          atLeast(v, from)
        );
        const below = advised.filter((v) => !atLeast(v, floor));
        expect(below, `${name} versions below ${floor}`).toEqual([]);
      });
    }
  }
});
