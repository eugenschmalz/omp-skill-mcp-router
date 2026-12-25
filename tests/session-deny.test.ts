// Synthetic hook tests; these do not run OMP or establish message delivery.
import { test, mock } from 'bun:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('session MCP denials filter judge input and in-flight hints, survive compaction, and remain isolated', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'router-deny-'));
  process.env.OMP_SKILL_ROUTER_AUDIT = join(dir, 'events.jsonl');
  writeFileSync(join(dir, 'skill-router-mcp.json'), JSON.stringify([
    { name: 'alpha', description: 'Alpha' }, { name: 'beta', description: 'Beta' },
  ]));
  const requests: any[] = [];
  let pending!: () => void;
  let delay = false;
  mock.module('@oh-my-pi/pi-coding-agent', () => ({ getAgentDir: () => dir, settings: {} }));
  mock.module('@oh-my-pi/pi-coding-agent/judgment', () => ({
    sharedJudgmentCache: () => ({}), journalJudgmentUsage: () => undefined,
    resolveJudge: () => ({ judge: (request: any) => {
      requests.push(request);
      const answer = () => ({ answers: Object.fromEntries(Object.keys(request.questions).map(key => [key, { type: 'noul', noul: 1 }])) });
      return delay ? new Promise(resolve => { pending = () => resolve(answer()); }) : Promise.resolve(answer());
    } }),
  }));
  try {
    const { default: activate } = await import('../src/index.ts');
    const hooks: Record<string, any> = {};
    let command!: (args: string, ctx: any) => Promise<void>;
    activate({ on: (name, fn) => { hooks[name] = fn; }, getAllTools: () => [], getActiveTools: () => [], registerCommand: (_name, options) => { command = options.handler; } });
    const notices: { text: string; level: string }[] = [];
    const context = (id: string) => ({ sessionManager: { getSessionId: () => id }, modelRegistry: {}, skills: [{ name: 'alpha', description: 'Skill' }], getContextUsage: () => ({ tokens: 0 }), ui: { notify: (text: string, level: string) => notices.push({ text, level }) } });
    const a = context('a'), b = context('b');
    const run = (ctx: typeof a) => hooks.before_agent_start({ reason: 'prompt', prompt: 'task' }, ctx);
    await command('deny alpha', a);
    await command('deny alpha', a);
    await command('status', a);
    assert.match(notices.at(-1)!.text, /denied MCP hints in this session: alpha;/);
    let result = await run(a);
    assert.deepEqual(Object.keys(requests.at(-1).questions), ['skill:alpha', 'mcp:beta']);
    assert.match(result.message.content, /skill:\/\/alpha/);
    assert.doesNotMatch(result.message.content, /For alpha,/);
    hooks.session_compact({ compactionEntry: { firstKeptEntryId: 'compact' } }, a);
    result = await run(a);
    assert.doesNotMatch(result.message.content, /For alpha,/);
    result = await run(b);
    assert.match(result.message.content, /For alpha,/);
    await command('undeny alpha', a);
    await command('undeny alpha', a);
    delay = true;
    const inflight = run(a);
    await command('deny alpha', a);
    pending();
    result = await inflight;
    assert.doesNotMatch(result.message.content, /For alpha,/);
    assert.match(result.message.content, /For beta,/);
    delay = false;
    await command('undeny alpha', a);
    result = await run(a);
    assert.match(result.message.content, /For alpha,/);
    const oldHint = { role: 'custom', customType: 'skill-router-hint', content: result.message.content };
    const other = { role: 'custom', customType: 'other', content: result.message.content };
    await command('deny alpha', a);
    const projected = hooks.context({ messages: [oldHint, other] }, a).messages;
    assert.doesNotMatch(projected[0].content, /For alpha,/);
    assert.match(projected[0].content, /For beta,/);
    assert.match(projected[0].content, /skill:\/\/alpha/);
    assert.equal(projected[1], other);
    assert.match(oldHint.content, /For alpha,/);
    assert.equal(hooks.context({ messages: [oldHint] }, b), undefined);
    await command('undeny alpha', a);
    await command('deny bad/name', a);
    assert.equal(notices.at(-1)!.level, 'warning');
    await command('status', a);
    assert.match(notices.at(-1)!.text, /denied MCP hints in this session: \(none\)/);
    hooks.session_shutdown({}, a);
    await command('status', a);
    assert.match(notices.at(-1)!.text, /denied MCP hints in this session: \(none\)/);
  } finally {
    mock.restore();
    delete process.env.OMP_SKILL_ROUTER_AUDIT;
    rmSync(dir, { recursive: true, force: true });
  }
});
