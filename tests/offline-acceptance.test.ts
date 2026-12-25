// Hook-level synthetic checks only: these do not run OMP, prove delivery, or model agent behavior.
import { test, mock } from 'bun:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function isolated(run: (fixture: { ctx: any; hooks: Record<string, any>; invoke: (prompt: string) => Promise<any>; dir: string }) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'router-offline-acceptance-'));
  const oldAudit = process.env.OMP_SKILL_ROUTER_AUDIT;
  const requests: any[] = [];
  mock.module('@oh-my-pi/pi-coding-agent', () => ({ getAgentDir: () => dir, settings: {} }));
  mock.module('@oh-my-pi/pi-coding-agent/judgment', () => ({
    sharedJudgmentCache: () => ({}),
    journalJudgmentUsage: () => undefined,
    resolveJudge: () => ({ judge: async (request: any) => {
      requests.push(request);
      return { answers: {}, provider: 'synthetic', model: 'synthetic' };
    } }),
  }));
  process.env.OMP_SKILL_ROUTER_AUDIT = join(dir, 'events.jsonl');
  writeFileSync(join(dir, 'skill-router-mcp.json'), '[]');
  try {
    const { default: activate } = await import('../src/index.ts');
    const hooks: Record<string, any> = {};
    activate({ on: (name, handler) => { hooks[name] = handler; }, getAllTools: () => [],
      getActiveTools: () => [], registerCommand: () => {} });
    const ctx = { sessionManager: { getSessionId: () => 'synthetic-session' }, modelRegistry: {},
      skills: [{ name: 'synthetic-skill', description: 'Synthetic task instructions.' }],
      getContextUsage: () => ({ tokens: 0 }), ui: { notify: () => {} } };
    const invoke = async (prompt: string) => {
      await hooks.before_agent_start({ reason: 'prompt', prompt }, ctx);
      assert.ok(requests.length, 'the hook must invoke the synthetic judge');
      return requests.at(-1);
    };
    await run({ ctx, hooks, invoke, dir });
  } finally {
    mock.restore();
    if (oldAudit === undefined) delete process.env.OMP_SKILL_ROUTER_AUDIT;
    else process.env.OMP_SKILL_ROUTER_AUDIT = oldAudit;
    rmSync(dir, { recursive: true, force: true });
  }
}

// The following Cyrillic and emoji strings are explicit multibyte Unicode code-point vectors.
test('A3 hook boundary: full current request survives beyond 4000 Unicode points', async () => {
  await isolated(async ({ invoke }) => {
    const prompt = 'начало ' + '😀'.repeat(4100) + ' конец: synthetic-intent';
    const request = await invoke(prompt);
    assert.ok(request.state.userPrompt === prompt, 'current request must remain complete');
  });
});

test('A3 hook boundary: continuation carries the last completed response', async () => {
  await isolated(async ({ hooks, ctx, invoke }) => {
    const initial = await invoke('Continue.');
    assert.equal(initial.state.lastAssistantSnippet, '');
    const answer = 'начало ' + '😀'.repeat(990) + ' конец';
    await hooks.message_end({ message: { role: 'assistant', content: answer, stopReason: 'stop' } }, ctx);
    const next = await invoke('Continue, using data from B.');
    assert.ok(next.state.lastAssistantSnippet === answer, 'eligible last response must remain complete');
    assert.ok(next.state.userPrompt === 'Continue, using data from B.', 'current instruction must remain complete');
  });
});

test('A3 hook boundary: descriptions through 2000 points are complete; excess excludes only that candidate', async () => {
  for (const size of [900, 901, 2000, 2001]) {
    await isolated(async ({ ctx, invoke }) => {
      const description = '😀'.repeat(size - 1) + 'я';
      ctx.skills[0].description = description;
      ctx.skills.push({ name: 'other-skill', description: 'Another synthetic task.' });
      const request = await invoke('Synthetic task');
      assert.ok(request.questions['skill:other-skill'], 'other candidate must remain eligible');
      const question = request.questions['skill:synthetic-skill'];
      if (size <= 2000) assert.ok(question?.instructions.includes(description), 'description must remain complete');
      else assert.equal(question, undefined, 'oversized description must exclude this candidate');
    });
  }
});
 
test('A3 hook boundary: completed response limits count Unicode points', async () => {
  for (const size of [600, 2000, 2001]) {
    await isolated(async ({ hooks, ctx, invoke }) => {
      const answer = 'начало' + '😀'.repeat(size - 11) + 'конец';
      assert.equal(Array.from(answer).length, size);
      await hooks.message_end({ message: { role: 'assistant', content: answer, stopReason: 'stop' } }, ctx);
      const snippet = (await invoke('Continue.')).state.lastAssistantSnippet;
      if (size <= 2000) assert.ok(snippet === answer, 'eligible response must remain complete');
      else {
        assert.ok(Array.from(snippet).length <= 2000, 'omission marker must fit within limit');
        assert.ok(snippet.startsWith('начало') && snippet.endsWith('конец'), 'both ends must remain');
        assert.ok(snippet !== answer, 'omitted middle must be marked');
        assert.ok(Array.from(snippet as string).some(character => character !== '😀' && !'началоконец'.includes(character)), 'missing middle needs a marker');
      }
    });
  }
});

test('A3 hook boundary: synthetic secret is absent from judge and audit', async () => {
  await isolated(async ({ invoke, dir }) => {
    const marker = 'synthetic-secret-marker-92851';
    const request = await invoke(`Synthetic task token=${marker}`);
    assert.ok(!JSON.stringify(request).includes(marker));
    const audit = readFileSync(join(dir, 'events.jsonl'), 'utf8');
    assert.ok(!audit.includes(marker));
  });
});
