import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const pkg: unknown = JSON.parse(
  readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'),
    'utf8'
  )
);

describe('manifest', () => {
  // A fresh Astro 7 scaffold does not install @astrojs/markdown-remark, and
  // Astro aborts the first build when remarkPlugins are set without it
  // (issue 3318). It must therefore arrive with this package.
  it('ships @astrojs/markdown-remark as a dependency, not an optional peer', () => {
    const name = '@astrojs/markdown-remark';
    expect(pkg).toHaveProperty(['dependencies', name]);
    expect(pkg).not.toHaveProperty(['peerDependencies', name]);
  });
});
