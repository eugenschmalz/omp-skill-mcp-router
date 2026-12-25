import { test, mock } from 'bun:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('status reports measured modelUsage separately from estimatedTokens, sums multi-batch once, and omits unmeasured/cached hits', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'router-model-usage-'));
  const auditPath = join(dir, 'events.jsonl');
  const previous = process.env.OMP_SKILL_ROUTER_AUDIT;
  process.env.OMP_SKILL_ROUTER_AUDIT = auditPath;
  writeFileSync(join(dir, 'skill-router-mcp.json'), '[]');

  const journaled: unknown[] = [];
  let batchHandler: (request: any, onUsage?: (entry: any) => void) => Promise<any>;
  mock.module('@oh-my-pi/pi-coding-agent', () => ({ getAgentDir: () => dir, settings: {} }));
  mock.module('@oh-my-pi/pi-coding-agent/judgment', () => ({
    sharedJudgmentCache: () => ({}),
    journalJudgmentUsage: () => (entry: unknown) => { journaled.push(entry); },
    resolveJudge: (options: any) => ({
      judge: async (request: any) => batchHandler(request, options.onUsage),
    }),
  }));

  try {
    const { default: activate } = await import('../src/index.ts');
    const hooks: Record<string, any> = {};
    const commands: Record<string, any> = {};
    activate(
      {
        on: (name, fn) => { hooks[name] = fn; },
        getAllTools: () => [],
        getActiveTools: () => [],
        registerCommand: (name, def) => { commands[name] = def; },
      },
      { fits: ({ questions }) => Object.keys(questions).length <= 2 },
    );

    const notifications: string[] = [];
    const ctx = {
      sessionManager: { getSessionId: () => 'synthetic-usage-session' },
      modelRegistry: {},
      skills: [
        { name: 'skill-a', description: 'Alpha task' },
        { name: 'skill-b', description: 'Beta task' },
        { name: 'skill-c', description: 'Gamma task' },
        { name: 'skill-d', description: 'Delta task' },
        { name: 'skill-e', description: 'Epsilon task' },
      ],
      getContextUsage: () => ({ tokens: 0 }),
      ui: { notify: (text: string) => { notifications.push(text); } },
    };

    const readStatus = async () => {
      notifications.length = 0;
      await commands['skill-router'].handler('status', ctx);
      assert.equal(notifications.length, 1);
      const match = notifications[0].match(/Recent window: (\{.*?\})\. Returned is not confirmed delivery\./);
      assert.ok(match, 'status notification must contain recent window JSON');
      return JSON.parse(match[1]);
    };

    const reply = (request: any) => ({
      answers: Object.fromEntries(Object.keys(request.questions).map(k => [k, { type: 'noul', noul: 0.9 }])),
      provider: 'synthetic',
      model: 'jev-offline',
    });

    // 1. Multi-batch evaluation (5 skills with fits<=2 -> 3 batches): summed once without double counting
    let batchIdx = 0;
    const perBatchUsage = [
      { input: 100, output: 10, cacheRead: 0, cacheWrite: 0 },
      { input: 120, output: 12, cacheRead: 5, cacheWrite: 0 },
      { input: 80, output: 8, cacheRead: 10, cacheWrite: 2 },
    ];
    batchHandler = async (request, onUsage) => {
      const usage = perBatchUsage[batchIdx++];
      onUsage?.({
        purpose: 'skill-router',
        usage: { ...usage, secretNote: 'PRIVATE_RAW_TEXT_SHOULD_NOT_APPEAR' },
        rawPrompt: 'PRIVATE_RAW_PROMPT',
      });
      return reply(request);
    };

    await hooks.before_agent_start({ reason: 'prompt', prompt: 'Multi-batch usage test' }, ctx);
    assert.equal(batchIdx, 3);
    assert.equal(journaled.length, 3, 'OMP journalJudgmentUsage must receive all 3 batch entries');

    const statusAfterMulti = await readStatus();
    assert.equal(statusAfterMulti.modelUsageRows, 1, 'one returned row per evaluation, no double counting');
    assert.deepEqual(statusAfterMulti.modelUsage, { input: 300, output: 30, cacheRead: 15, cacheWrite: 2 });
    assert.ok(statusAfterMulti.totals.estimatedTokens > 0, 'local estimatedTokens remains separate');
    assert.equal(readFileSync(auditPath, 'utf8').includes('PRIVATE_RAW'), false, 'raw text must not leak into audit');

    // 2. Fully cached hit (onUsage not called) and unmeasured all-zero error fallback -> must not add measured rows or fabricate zeros
    const auditHitPath = join(dir, 'events-hit.jsonl');
    process.env.OMP_SKILL_ROUTER_AUDIT = auditHitPath;
    const hooksHit: Record<string, any> = {};
    const commandsHit: Record<string, any> = {};
    activate(
      {
        on: (name, fn) => { hooksHit[name] = fn; },
        getAllTools: () => [],
        getActiveTools: () => [],
        registerCommand: (name, def) => { commandsHit[name] = def; },
      },
      { fits: ({ questions }) => Object.keys(questions).length <= 2 },
    );

    // 2a. Fully cached: onUsage never fires
    batchHandler = async request => reply(request);
    await hooksHit.before_agent_start({ reason: 'prompt', prompt: 'Cached hit test' }, ctx);

    // 2b. Unmeasured all-zero usage (e.g., error fallback): must not fabricate measured 0s
    batchHandler = async (request, onUsage) => {
      onUsage?.({ purpose: 'skill-router', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } });
      return reply(request);
    };
    await hooksHit.before_agent_start({ reason: 'prompt', prompt: 'Zero fallback test' }, ctx);

    notifications.length = 0;
    await commandsHit['skill-router'].handler('status', ctx);
    const hitMatch = notifications[0].match(/Recent window: (\{.*?\})\. Returned is not confirmed delivery\./);
    assert.ok(hitMatch);
    const statusHit = JSON.parse(hitMatch[1]);
    assert.equal(statusHit.modelUsageRows, 0);
    assert.deepEqual(statusHit.modelUsage, {});
  } finally {
    mock.restore();
    if (previous === undefined) delete process.env.OMP_SKILL_ROUTER_AUDIT;
    else process.env.OMP_SKILL_ROUTER_AUDIT = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});
