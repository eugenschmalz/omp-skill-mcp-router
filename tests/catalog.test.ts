import { test, mock } from 'bun:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('runtime configuration controls core eligibility, catalog, description limit and session threshold', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'router-config-hook-'));
  const previous = process.env.OMP_SKILL_ROUTER_AUDIT;
  process.env.OMP_SKILL_ROUTER_AUDIT = join(dir, 'events.jsonl');
  writeFileSync(join(dir, 'skill-router.json'), JSON.stringify({
    coreSkills: ['core-a'], threshold: 0.9, timeoutMs: 1000, concurrency: 1,
    maxDescriptionChars: 4, mcpCatalogFile: 'custom.json',
  }));
  writeFileSync(join(dir, 'custom.json'), JSON.stringify([{ name: 'server', description: 'test' }]));
  const requests: { questions: Record<string, unknown> }[] = [];
  mock.module('@oh-my-pi/pi-coding-agent', () => ({ getAgentDir: () => dir, settings: {} }));
  mock.module('@oh-my-pi/pi-coding-agent/judgment', () => ({
    sharedJudgmentCache: () => ({}), journalJudgmentUsage: () => undefined,
    resolveJudge: () => ({ judge: async (request: { questions: Record<string, unknown> }) => {
      requests.push(request);
      return { answers: Object.fromEntries(Object.keys(request.questions).map(key => [key, { type: 'noul', noul: 0.8 }])) };
    } }),
  }));
  try {
    const { default: activate } = await import('../src/index.ts');
    const hooks: Record<string, any> = {};
    let command!: (args: string, ctx: any) => Promise<void>;
    activate({ on: (name, handler) => { hooks[name] = handler; }, getAllTools: () => [], getActiveTools: () => [],
      registerCommand: (_name, options) => { command = options.handler; } });
    const ctx = { sessionManager: { getSessionId: () => 'config-test' }, modelRegistry: {},
      skills: [{ name: 'core-a', description: 'core' }, { name: 'skill-alpha', description: 'longer' }],
      getContextUsage: () => ({ tokens: 0 }), ui: { notify: () => {} } };
    let result = await hooks.before_agent_start({ reason: 'prompt', prompt: 'task' }, ctx);
    assert.deepEqual(Object.keys(requests[0].questions), ['mcp:server']);
    assert.doesNotMatch(result.message.content, /For server/);
    await command('threshold 0.7', ctx);
    result = await hooks.before_agent_start({ reason: 'prompt', prompt: 'task' }, ctx);
    assert.match(result.message.content, /For server/);
    hooks.session_compact({ compactionEntry: { firstKeptEntryId: 'compact' } }, ctx);
    await hooks.before_agent_start({ reason: 'prompt', prompt: 'task' }, ctx);
    assert.deepEqual(Object.keys(requests[2].questions), ['skill:core-a', 'mcp:server']);
  } finally {
    mock.restore();
    if (previous === undefined) delete process.env.OMP_SKILL_ROUTER_AUDIT;
    else process.env.OMP_SKILL_ROUTER_AUDIT = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

// Both runtime imports are replaced before loading the extension: no OMP profile or judge is used.
test('hook asks only about the explicit MCP catalog and keeps evaluating skills on catalog failure', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'router-catalog-'));
  const catalog = join(dir, 'skill-router-mcp.json');
  const audit = join(dir, 'events.jsonl');
  const oldAudit = process.env.OMP_SKILL_ROUTER_AUDIT;
  process.env.OMP_SKILL_ROUTER_AUDIT = audit;
  let questions: any;
  let judgeHandler = async (request: any): Promise<any> => ({
    answers: Object.fromEntries(Object.keys(request.questions).map(key => [key, { type: 'noul', noul: 0 }])),
    provider: 'synthetic', model: 'synthetic',
  });
  mock.module('@oh-my-pi/pi-coding-agent', () => ({ getAgentDir: () => dir, settings: {} }));
  mock.module('@oh-my-pi/pi-coding-agent/judgment', () => ({
    sharedJudgmentCache: () => ({}), journalJudgmentUsage: () => undefined,
    resolveJudge: () => ({ judge: async (request: any) => {
      questions = request.questions;
      return judgeHandler(request);
    } }),
  }));
  try {
    const { default: activate } = await import('../src/index.ts');
    const hooks: Record<string, any> = {};
    let tools: { name: string; mcpServerName: string; mcpToolName: string }[] = [];
    let active: string[] = [];
    let command!: (args: string, ctx: any) => Promise<void>;
    activate({ on: (name, handler) => { hooks[name] = handler; }, getAllTools: () => tools,
      getActiveTools: () => active, registerCommand: (_name, options) => { command = options.handler; } });
    const warnings = [];
    const ctx = { sessionManager: { getSessionId: () => 'synthetic' }, modelRegistry: {},
      skills: [{ name: 'synthetic-skill', description: 'Synthetic skill description.' }],
      getContextUsage: () => ({ tokens: 0 }), ui: { notify: (text: string, level: string) => warnings.push({ text, level }) } };
    const run = async () => { questions = undefined; return hooks.before_agent_start({ reason: 'prompt', prompt: 'Synthetic task' }, ctx); };
    writeFileSync(join(dir, 'mcp.json'), JSON.stringify({ mcpServers: { sentry: {} } }));
    writeFileSync(catalog, JSON.stringify([{ name: 'imaginary-server', description: 'Synthetic server workflow' }]));
    await run();
    assert.deepEqual(Object.keys(questions), ['skill:synthetic-skill', 'mcp:imaginary-server']);
    assert.match(questions['mcp:imaginary-server'].instructions, /Synthetic server workflow/);
    assert.equal(warnings.length, 0);

    rmSync(catalog);
    let result = await run();
    assert.deepEqual(Object.keys(questions), ['skill:synthetic-skill']);
    assert.match(result.message.content, /MCP catalog unavailable/);

    mkdirSync(catalog); // Reading a directory as a file fails even when tests run as root.
    result = await run();
    assert.deepEqual(Object.keys(questions), ['skill:synthetic-skill']);
    assert.match(result.message.content, /MCP catalog unavailable/);
    rmSync(catalog, { recursive: true });

    writeFileSync(catalog, '{invalid');
    result = await run();
    assert.deepEqual(Object.keys(questions), ['skill:synthetic-skill']);
    assert.match(result.message.content, /MCP catalog unavailable/);

    writeFileSync(catalog, JSON.stringify([{ name: 'imaginary-server', description: 'Synthetic server workflow' }]));
    let captured: any;
    judgeHandler = async request => {
      captured = request;
      return { answers: Object.fromEntries(Object.keys(request.questions).map(key => [key, { type: 'noul', noul: 1 }])), provider: 'synthetic', model: 'synthetic' };
    };
    // Multibyte Unicode vectors exercise code-point limits and redaction.
    const previous = '😀'.repeat(2001);
    hooks.message_end({ message: { role: 'assistant', stopReason: 'stop', content: previous } }, ctx);
    ctx.skills = [{ name: 'synthetic-skill', description: 'я'.repeat(2000) }, { name: 'too-long', description: '😀'.repeat(2001) }];
    result = await hooks.before_agent_start({ reason: 'prompt', prompt: 'x'.repeat(4001) + ' end' }, ctx);
    assert.equal(captured.state.userPrompt, 'x'.repeat(4001) + ' end');
    assert.equal(Array.from(captured.state.lastAssistantSnippet).length, 2000);
    assert.match(captured.state.lastAssistantSnippet, /omitted/);
    assert.ok(captured.questions['skill:synthetic-skill'].instructions.includes('я'.repeat(2000)));
    assert.equal(captured.questions['skill:too-long'], undefined);
    assert.match(result.message.content, /exceed/);

    hooks.message_end({ message: { role: 'assistant', stopReason: 'stop', content: '😀'.repeat(2000) } }, ctx);
    ctx.skills = [{ name: 'synthetic-skill', description: 'api_key=synthetic-secret ' + 'я'.repeat(900) }];
    result = await hooks.before_agent_start({ reason: 'prompt', prompt: 'password=synthetic-password' }, ctx);
    assert.equal(captured.state.lastAssistantSnippet, '😀'.repeat(2000));
    assert.equal(captured.state.userPrompt, '[redacted]');
    assert.doesNotMatch(captured.questions['skill:synthetic-skill'].instructions, /synthetic-secret/);
    const auditText = readFileSync(audit, 'utf8');
    assert.doesNotMatch(auditText, /synthetic-password|synthetic-secret|я{20}/);

    let resolveFirst!: () => void;
    judgeHandler = request => new Promise(resolve => { resolveFirst = () => resolve({
      answers: Object.fromEntries(Object.keys(request.questions).map(key => [key, { type: 'noul', noul: 1 }])),
      provider: 'synthetic', model: 'synthetic',
    }); });
    const first = run();
    const finishFirst = resolveFirst;
    const second = run();
    const finishSecond = resolveFirst;
    tools = [{ name: 'unrelated-normalization', mcpServerName: 'imaginary-server', mcpToolName: 'operation' }];
    active = ['unrelated-normalization'];
    finishSecond();
    result = await second;
    assert.doesNotMatch(result.message.content, /For imaginary-server/);
    finishFirst();
    assert.equal(await first, undefined);

    const waiting = run();
    const finishWaiting = resolveFirst;
    await command('off', ctx);
    await command('on', ctx);
    finishWaiting();
    assert.equal(await waiting, undefined);

    const controller = new AbortController();
    const cancelled = hooks.before_agent_start({ reason: 'prompt', prompt: 'Synthetic task', signal: controller.signal }, ctx);
    const finishCancelled = resolveFirst;
    controller.abort();
    assert.equal(await cancelled, undefined);
    finishCancelled();

    judgeHandler = async () => ({ answers: {}, provider: 'synthetic', model: 'synthetic' });
    result = await run();
    assert.match(result.message.content, /missing or invalid/);
    judgeHandler = async request => ({
      answers: Object.fromEntries(Object.keys(request.questions).map(key => [key, { type: 'noul', noul: 0 }])),
      provider: 'synthetic', model: 'synthetic',
    });
    assert.equal(await run(), undefined);
  } finally {
    mock.restore();
    if (oldAudit === undefined) delete process.env.OMP_SKILL_ROUTER_AUDIT;
    else process.env.OMP_SKILL_ROUTER_AUDIT = oldAudit;
    rmSync(dir, { recursive: true, force: true });
  }
});
