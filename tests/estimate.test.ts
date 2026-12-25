import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Audit } from '../src/audit.js';
import { estimateRequestTokens } from '../src/estimate.js';

test('missing request is unknown, while present arguments use the documented UTF-8 heuristic', () => {
  assert.equal(estimateRequestTokens(undefined), undefined);
  // Multibyte Unicode vector verifies the UTF-8 byte estimate.
  const request = {
    state: { lastAssistantSnippet: '', userPrompt: 'Привет 😀 "\\' },
    questions: { 'skill:example': { type: 'noul' as const, instructions: 'synthetic' } },
  };
  const bytes = new TextEncoder().encode(JSON.stringify(request)).length;
  assert.equal(estimateRequestTokens(request), Math.ceil(bytes / 4));
  assert.ok(bytes > JSON.stringify(request).length);
});

test('local estimates do not manufacture actual model usage', () => {
  const dir = mkdtempSync(join(tmpdir(), 'router-estimate-'));
  try {
    const audit = new Audit(join(dir, 'audit.jsonl'));
    const estimatedTokens = estimateRequestTokens({
      state: { lastAssistantSnippet: '', userPrompt: 'synthetic' }, questions: {},
    });
    assert.ok(estimatedTokens !== undefined);
    assert.equal(audit.append({ ts: 1, event: 'attempt', estimatedTokens }), true);
    assert.equal(audit.append({ ts: 2, event: 'returned' }), true);
    assert.equal(audit.append({ ts: 3, event: 'judged', modelUsage: { input: 7 } }), true);
    const rows = audit.tail(3);
    assert.equal(rows[0]?.estimatedTokens, estimatedTokens);
    assert.equal(rows[0]?.modelUsage, undefined);
    assert.equal(rows[1]?.estimatedTokens, undefined);
    assert.equal(rows[1]?.modelUsage, undefined);
    assert.equal(rows[2]?.estimatedTokens, undefined);
    assert.deepEqual(rows[2]?.modelUsage, { input: 7 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
