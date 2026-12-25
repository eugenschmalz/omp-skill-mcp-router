import { test, mock } from 'bun:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planBatches, evaluateBatches, type Request, type Questions } from '../src/batching.ts';

const state = { userPrompt: 'запрос 😀 "quoted"', lastAssistantSnippet: 'предыдущий\\ответ' };
// Multibyte Unicode vectors exercise UTF-8 request sizing.
const makeQuestions = (count: number): Questions => Object.fromEntries(Array.from({ length: count }, (_, i) => [`skill:k${i}`, { type: 'noul', instructions: `вопрос 😀 "${i}"` }]));
const bytes = (request: unknown) => new TextEncoder().encode(JSON.stringify(request)).length;
const score = (noul: number) => ({ type: 'noul', noul });

test('known exact request boundary preserves state and keys; oversized single question is skipped', async () => {
  const questions = makeQuestions(4);
  const original = structuredClone({ state, questions });
  const wholeSize = bytes({ state, questions });
  assert.equal(planBatches(state, questions, request => bytes(request) <= wholeSize).batches.length, 1);
  const pairSize = bytes({ state, questions: Object.fromEntries(Object.entries(questions).slice(0, 2)) });
  const plan = planBatches(state, questions, request => bytes(request) <= pairSize);
  assert.equal(plan.batches.length, 2);
  const requests: Request[] = [];
  const result = await evaluateBatches(state, plan, async request => {
    requests.push(request);
    return { answers: Object.fromEntries(Object.keys(request.questions).map(key => [key, score(1)])) };
  });
  assert.equal(result.evaluated, 4);
  assert.deepEqual(requests.flatMap(request => Object.keys(request.questions)), Object.keys(questions));
  assert.ok(requests.every(request => request.state === state && bytes(request) <= pairSize));
  assert.deepEqual({ state, questions }, original);
  assert.equal(planBatches(state, questions).batches.length, 1);
  const tiny = planBatches(state, questions, request => bytes(request) < bytes({ state, questions: { 'skill:k0': questions['skill:k0'] } }));
  assert.equal(tiny.oversized, 4);
  assert.equal(tiny.batches.length, 0);
});

test('valid zero is evaluated; unknown, invalid, missing and rejected batch responses are not', async () => {
  const questions = makeQuestions(8);
  const plan = planBatches(state, questions, request => Object.keys(request.questions).length <= 4);
  const result = await evaluateBatches(state, plan, async ({ questions: batch }) => {
    if ('skill:k4' in batch) throw new Error('backend size refusal');
    return { answers: { 'skill:k0': score(0), 'skill:k1': score(NaN), 'skill:k2': { type: 'wrong', noul: 1 }, 'skill:unknown': score(1) } };
  });
  assert.deepEqual(result.answers, { 'skill:k0': score(0) });
  assert.equal(result.evaluated, 1);
  assert.equal(result.invalid_response, 3);
  assert.equal(result.judge_error, 4);
  assert.equal(result.timeout, 0);
});

test('one shared deadline keeps completed batches and ignores late replies with bounded concurrency', async () => {
  const plan = planBatches(state, makeQuestions(5), request => Object.keys(request.questions).length === 1);
  let finishLate!: () => void;
  let calls = 0;
  const result = await evaluateBatches(state, plan, async ({ questions }) => {
    calls++;
    if ('skill:k0' in questions) return { answers: { 'skill:k0': score(1) } };
    return new Promise(resolve => { finishLate = () => resolve({ answers: Object.fromEntries(Object.keys(questions).map(key => [key, score(1)])) }); });
  }, { timeoutMs: 30, concurrency: 2 });
  assert.equal(calls, 3);
  assert.equal(result.evaluated, 1);
  assert.equal(result.timeout, 4);
  finishLate();
  await Promise.resolve();
  assert.deepEqual(result.answers, { 'skill:k0': score(1) });
  assert.equal(result.evaluated, 1);
});

test('external cancellation interrupts waiting without treating it as timeout', async () => {
  const controller = new AbortController();
  const waiting = evaluateBatches(state, planBatches(state, makeQuestions(1)), () => new Promise(() => {}), { signal: controller.signal });
  controller.abort();
  const result = await waiting;
  assert.equal(result.cancelled, true);
  assert.equal(result.timeout, 0);
});


test('hook combines batches, reports incomplete evaluation, and distinguishes complete zeros', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'router-batches-'));
  const audit = join(dir, 'events.jsonl');
  const previous = process.env.OMP_SKILL_ROUTER_AUDIT;
  process.env.OMP_SKILL_ROUTER_AUDIT = audit;
  writeFileSync(join(dir, 'skill-router-mcp.json'), '[]');
  let handler: (request: Request) => Promise<any>;
  let requests: Request[] = [];
  mock.module('@oh-my-pi/pi-coding-agent', () => ({ getAgentDir: () => dir, settings: {} }));
  mock.module('@oh-my-pi/pi-coding-agent/judgment', () => ({
    sharedJudgmentCache: () => ({}), journalJudgmentUsage: () => undefined,
    resolveJudge: () => ({ judge: (request: Request) => { requests.push(request); return handler(request); } }),
  }));
  try {
    const { default: activate } = await import('../src/index.ts');
    const hooks: Record<string, any> = {};
    activate({ on: (name, fn) => { hooks[name] = fn; }, getAllTools: () => [], getActiveTools: () => [], registerCommand: () => {} },
      { fits: ({ questions }) => Object.keys(questions).length <= 3 && !Object.values(questions).some(q => q.instructions.includes('OVERSIZED_MARKER')) });
    const ctx = { sessionManager: { getSessionId: () => 'synthetic-batching' }, modelRegistry: {},
      skills: [] as { name: string; description: string }[], getContextUsage: () => ({ tokens: 0 }), ui: { notify: () => {} } };
    const run = () => hooks.before_agent_start({ reason: 'prompt', prompt: 'Synthetic task 😀' }, ctx);
    const reply = (request: Request, value: number) => ({ answers: Object.fromEntries(Object.keys(request.questions).map(key => [key, { type: 'noul', noul: value }])), provider: 'synthetic', model: 'synthetic' });
    handler = async request => reply(request, 0.7);
    let result;
    for (const count of [10, 11, 20, 25, 50]) {
      requests = [];
      ctx.skills = Array.from({ length: count }, (_, i) => ({ name: `item-${i}`, description: `text ${i}` }));
      result = await run();
      const lines: string[] = result.message.content.split('\n').filter((line: string) => line.startsWith('- Apply skill://'));
      assert.equal(lines.length, count);
      assert.deepEqual(lines.map(line => line.match(/skill:\/\/(.*?) /)![1]), ctx.skills.map(skill => skill.name));
      assert.equal(requests.length, Math.ceil(count / 3));
      assert.deepEqual(requests.flatMap(request => Object.keys(request.questions)), ctx.skills.map(skill => `skill:${skill.name}`));
      assert.ok(requests.every(request => request.state.userPrompt === 'Synthetic task 😀'));
    }
    requests = [];
    ctx.skills = [{ name: 'good', description: 'ordinary' }, { name: 'large', description: 'OVERSIZED_MARKER' }];
    result = await run();
    assert.match(result.message.content, /skill:\/\/good/);
    assert.match(result.message.content, /1 candidates exceeded/);
    assert.equal(requests.length, 1);
    assert.deepEqual(Object.keys(requests[0].questions), ['skill:good']);
    ctx.skills = Array.from({ length: 4 }, (_, i) => ({ name: `item-${i}`, description: 'ordinary' }));
    handler = async request => {
      if ('skill:item-3' in request.questions) throw new Error('size refusal');
      return reply(request, 0.8);
    };
    result = await run();
    assert.match(result.message.content, /skill:\/\/item-0/);
    assert.match(result.message.content, /Judgment failed; 1 candidates/);
    handler = async request => reply(request, 0);
    assert.equal(await run(), undefined);
    handler = async () => ({ answers: {} });
    result = await run();
    assert.match(result.message.content, /4 candidates had missing or invalid/);
    handler = async request => ({ answers: Object.fromEntries(Object.keys(request.questions).map(key =>
      [key, { type: 'noul', noul: ({ 'skill:item-0': 0.699, 'skill:item-1': 0.7, 'skill:item-2': 0.9, 'skill:item-3': NaN } as Record<string, number>)[key] }])) });
    result = await run();
    assert.match(result.message.content, /1 candidates had missing or invalid/);
    assert.doesNotMatch(result.message.content, /skill:\/\/item-0/);
    assert.ok(result.message.content.indexOf('skill://item-2') < result.message.content.indexOf('skill://item-1'));
    let finishLate!: () => void;
    handler = request => {
      if ('skill:item-3' in request.questions) return new Promise(resolve => { finishLate = () => resolve(reply(request, 1)); });
      return Promise.resolve(reply(request, 0.8));
    };
    result = await run();
    assert.match(result.message.content, /Judgment timed out; 1 candidates/);
    assert.match(result.message.content, /skill:\/\/item-0/);
    assert.doesNotMatch(result.message.content, /skill:\/\/item-3/);
    finishLate();
    await Promise.resolve();
    handler = async request => reply(request, 0);
    assert.equal(await run(), undefined);
    const rows = readFileSync(audit, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.ok(rows.some(row => row.event === 'attempt' && row.batches === 17));
    assert.ok(rows.some(row => row.event === 'returned' && row.reason === 'budget' && row.evaluated === 1 && row.skipped === 1));
    assert.ok(rows.some(row => row.event === 'returned' && row.reason === 'judge_error' && row.evaluated === 3 && row.skipped === 1));
    assert.ok(rows.some(row => row.event === 'returned' && !row.reason && row.evaluated === 4 && row.skipped === 0));
    assert.ok(!rows.some(row => row.event === 'delivered'));
  } finally {
    mock.restore();
    if (previous === undefined) delete process.env.OMP_SKILL_ROUTER_AUDIT;
    else process.env.OMP_SKILL_ROUTER_AUDIT = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});
