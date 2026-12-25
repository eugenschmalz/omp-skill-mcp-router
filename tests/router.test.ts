import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { candidates, hint, RouterState, select, skillRead, type Candidate } from '../src/router.js';

const item = (name: string) => ({ name, description: 'catalog text' });
const score = (noul: unknown) => ({ type: 'noul', noul });

test('core eligibility crosses the exact boundary and previous reads or hints do not exclude resources', () => {
  const state = new RouterState();
  const core = new Set(['core-a', 'core-b']);
  const skills = [...core, 'extra'].map(item);
  const servers = [item('extra')];
  const pool = (tokens: number) => candidates(state, skills, servers, tokens, core);
  assert.deepEqual(pool(119999).map(x => x.kind + ':' + x.name), ['skill:extra', 'mcp:extra']);
  assert.equal(pool(120000).length, 4);
  state.loadedSkills.add('extra');
  state.hintedSkills.add('core-a');
  state.hintedMcp.add('extra');
  assert.equal(pool(120000).length, 4);
  state.compact();
  assert.equal(state.epoch, 1);
  assert.equal(state.compacted, true);
  assert.deepEqual(pool(0).map(x => x.name), [...skills.map(x => x.name), 'extra']);
});

test('only valid native probabilities for offered keys pass the inclusive threshold', () => {
  const offered: Candidate[] = ['a','b','c','d','e','f','g','h','i'].map(name => ({ ...item(name), kind: 'skill' }));
  const answers = { 'skill:a': score(0.7), 'skill:b': score(1.1), 'skill:c': score('1'), 'skill:d': score(NaN), 'skill:e': score(Infinity), 'skill:f': score(-1), 'skill:g': 1, 'skill:h': { type: 'other', noul: 1 }, 'skill:i': score(0.699), 'mcp:a': score(1) };
  assert.deepEqual(select(offered, answers, 0.7), [{ kind: 'skill', name: 'a', p: 0.7 }]);
  assert.deepEqual(select(offered, null, 0), []);
  assert.deepEqual(select(offered, Object.create(answers), 0), []);
});

test('ranking is stable and unlimited across both kinds', () => {
  const offered: Candidate[] = Array.from({length: 12}, (_, i) => ({ ...item(String(i)), kind: i % 2 ? 'mcp' : 'skill' }));
  const answers = Object.fromEntries(offered.map(c => [c.kind + ':' + c.name, score(c.name === '11' ? 1 : 0.8)]));
  assert.deepEqual(select(offered, answers, 0).map(x => x.name), ['11','0','1','2','3','4','5','6','7','8','9','10']);
});

test('all qualifying candidates survive and duplicate catalog keys are unique', () => {
  for (const count of [10, 11, 20, 25, 50]) {
    const offered: Candidate[] = Array.from({ length: count }, (_, i) => ({ ...item(`skill-${i}`), kind: 'skill' }));
    const answers = Object.fromEntries(offered.map(c => [`skill:${c.name}`, score(0.7)]));
    const selected = select([...offered, offered[0]!], answers, 0.7);
    assert.equal(selected.length, count);
    assert.equal(hint(selected).split('\n').length, count);
  }
});

test('only catalog identifiers appear in hints, never descriptions or unsafe command arguments', () => {
  const state = new RouterState();
  const pool = candidates(state, [item('team:lint'), item('../secret')], [item('docs'), item('--replace'), item('bad\nname')], 0);
  assert.deepEqual(pool.map(x => x.name), ['team:lint', 'docs']);
  const text = hint([...pool.map(c => ({ ...c, p: 1 })), {kind: 'mcp', name: 'oops;false', p: 1}]);
  assert.match(text, /read skill:\/\/team:lint/);
  assert.match(text, /only if inactivity and authorization are confirmed/);
  assert.doesNotMatch(text, /catalog text|oops|[^\x00-\x7f]/);
  assert.equal(hint([]), '');
});

test('only exact skill reads count, with an optional SKILL.md suffix', () => {
  for (const name of ['lint', 'team:lint', 'team/lint']) {
    assert.equal(skillRead('skill://' + name), name);
    assert.equal(skillRead('skill://' + name + '/SKILL.md'), name);
  }
  for (const path of [null, 3, 'lint', 'skill://', 'skill://lint/notes.md', 'skill://lint/../other', 'skill://lint?raw', 'skill://lint\n']) assert.equal(skillRead(path), undefined);
});
