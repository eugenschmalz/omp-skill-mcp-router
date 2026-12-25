import { test, expect } from 'bun:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';

const defaults = { coreSkills: [], threshold: 0.7, timeoutMs: 2500, concurrency: 3, maxDescriptionChars: 2000, mcpCatalogFile: 'skill-router-mcp.json' };

test('loads defaults and validates each configuration field independently', () => {
  const dir = mkdtempSync(join(tmpdir(), 'router-config-'));
  const path = join(dir, 'config.json');
  try {
    expect(loadConfig(path)).toEqual(defaults);
    writeFileSync(path, '{bad');
    expect(loadConfig(path)).toEqual(defaults);
    const custom = { coreSkills: ['core-a'], threshold: 0.9, timeoutMs: 100, concurrency: 2, maxDescriptionChars: 50, mcpCatalogFile: 'catalog/mcp.json' };
    writeFileSync(path, JSON.stringify(custom));
    expect(loadConfig(path)).toEqual(custom);
    writeFileSync(path, JSON.stringify({ coreSkills: ['core-a', 1], threshold: 0, timeoutMs: -1, concurrency: 2, maxDescriptionChars: '20', mcpCatalogFile: '../unsafe' }));
    expect(loadConfig(path)).toEqual({ ...defaults, concurrency: 2 });
    for (const file of ['/absolute', '', 'a/../b', 'C:\\unsafe', 'a//b']) {
      writeFileSync(path, JSON.stringify({ mcpCatalogFile: file }));
      expect(loadConfig(path).mcpCatalogFile).toBe(defaults.mcpCatalogFile);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
