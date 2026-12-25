import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { appendFileSync, chmodSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Audit } from '../src/audit.js';

function fixture(run: (path: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'router-audit-'));
  try { run(join(dir, 'audit.jsonl')); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}

test('only approved metadata is written, including within matches', () => fixture(path => {
  const audit = new Audit(path);
  const row = { ts: 1, event: 'judged' as const, model: 'test', latencyMs: 3,
    prompt: 'private prompt', error: 'private failure',
    matches: [{ kind: 'skill' as const, name: 'lint', p: 0.8, reason: 'private reason' }] };
  assert.equal(audit.append(row), true);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(readFileSync(path, 'utf8').includes('private'), false);
  assert.deepEqual(audit.tail(1), [{ ts: 1, event: 'judged', model: 'test', latencyMs: 3,
    matches: [{ kind: 'skill', name: 'lint', p: 0.8 }] }]);
}));

test('tail returns recent valid rows in order despite damaged and oversized lines', () => fixture(path => {
  const audit = new Audit(path);
  audit.append({ ts: 1, event: 'hint' });
  appendFileSync(path, 'x'.repeat(300_000) + '\nnull\n');
  audit.append({ ts: 2, event: 'hit', skill: 'lint' });
  appendFileSync(path, '{bad\n{"ts":3,"event":"other"}\n');
  audit.append({ ts: 4, event: 'judge_error' });
  assert.deepEqual(audit.tail(10).map(r => r.ts), [2, 4]);
  assert.deepEqual(audit.tail(1).map(r => r.ts), [4]);
  assert.deepEqual(audit.tail(0), []);
}));

test('summary counts bounded events and separates measured usage from local estimates', () => fixture(path => {
  const audit = new Audit(path);
  audit.append({ ts: 1, event: 'attempt', promptChars: 20, contextChars: 10, candidates: 3 });
  audit.append({ ts: 2, event: 'returned', evaluated: 2, skipped: 1, batches: 1,
    estimatedTokens: 25, latencyMs: 8, reason: 'timeout', modelUsage: { input: 31, cacheRead: 0 } });
  audit.append({ ts: 3, event: 'stale', reason: 'stale' });
  audit.append({ ts: 4, event: 'hint' });
  assert.deepEqual(audit.summary(3), {
    limit: 3, count: 3, start: 2, end: 4,
    events: { returned: 1, stale: 1, hint: 1 }, reasons: { timeout: 1, stale: 1 },
    metricsRows: 1, totals: { batches: 1, evaluated: 2, skipped: 1, estimatedTokens: 25, latencyMs: 8 },
    modelUsageRows: 1, modelUsage: { input: 31, cacheRead: 0 },
  });
  assert.deepEqual(audit.summary(1).modelUsage, {});
  assert.equal(audit.summary(1).modelUsageRows, 0);
  assert.equal(audit.summary(1000).limit, 50);
  assert.deepEqual(audit.summary(0), {
    limit: 0, count: 0, start: null, end: null, events: {}, reasons: {},
    metricsRows: 0, totals: {}, modelUsageRows: 0, modelUsage: {},
  });
}));

test('new audit fields reject invalid metadata and discard nested text', () => fixture(path => {
  const audit = new Audit(path);
  const row = { ts: 1, event: 'returned' as const, promptChars: 11,
    modelUsage: { input: 4, output: 2, secret: 'private nested text' },
    prompt: 'private prompt', description: 'private description' };
  assert.equal(audit.append(row), true);
  assert.equal(readFileSync(path, 'utf8').includes('private'), false);
  assert.deepEqual(audit.tail(1), [{ ts: 1, event: 'returned', promptChars: 11, modelUsage: { input: 4, output: 2 } }]);
  assert.equal(audit.append({ ts: 2, event: 'attempt', candidates: -1 }), false);
  assert.equal(audit.append({ ts: 2, event: 'attempt', estimatedTokens: NaN }), false);
  assert.equal(audit.append({ ts: 2, event: 'attempt', modelUsage: { input: Infinity } }), false);
  assert.equal(audit.append({ ts: 2, event: 'stale', reason: 'private reason' as never }), false);
  assert.equal(audit.summary(50).count, 1);
}));

test('symlinks and permissive existing files are neither read nor changed', () => fixture(path => {
  const audit = new Audit(path);
  const row = { ts: 1, event: 'hint' as const };
  assert.equal(audit.append(row), true);
  const original = readFileSync(path, 'utf8');
  symlinkSync(path, path + '.link');
  const link = new Audit(path + '.link');
  assert.equal(link.append(row), false);
  assert.deepEqual(link.tail(1), []);
  chmodSync(path, 0o644);
  assert.equal(audit.append(row), false);
  assert.deepEqual(audit.tail(1), []);
  assert.equal(readFileSync(path, 'utf8'), original);
}));
