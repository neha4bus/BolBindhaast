import test from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../public/compare.js';
import { LENGTHS } from '../public/topics.js';

const take = (o = {}) => ({
  metrics: { fillers: 9, span: 60, longestPause: 3.2, wpm: 98, ...o.metrics },
  seconds: o.seconds ?? 40, limits: LENGTHS.full,
  checks: o.checks === undefined ? { point: 14, reason: false, finished: false } : o.checks,
});
const verdicts = (a, b) => Object.fromEntries(compare(a, b).rows.map((r) => [r.name, r.verdict]));

test('real improvement is called better everywhere', () => {
  const after = take({ metrics: { fillers: 3, longestPause: 1.1, wpm: 124 }, seconds: 75, checks: { point: 2, reason: true, finished: true } });
  assert.ok(Object.values(verdicts(take(), after)).every((v) => v === 'better'));
  assert.ok(Object.values(verdicts(after, take())).every((v) => v === 'worse'));
  assert.match(compare(take(), after).headline, /Nothing slipped/);
});
test('small changes are the same, not progress', () => {
  const r = compare(take(), take({ metrics: { fillers: 8.5, longestPause: 3, wpm: 101 }, seconds: 42, checks: { point: 13, reason: false, finished: false } }));
  assert.ok(r.rows.every((x) => x.verdict === 'same')); assert.match(r.headline, /About the same/);
});
test('any pace inside the comfortable range is equally good', () => {
  assert.equal(verdicts(take({ metrics: { wpm: 120 } }), take({ metrics: { wpm: 160 } }))['Words a minute'], 'same');
});
test('no verdict on what the coach has not judged or could not prove', () => {
  const waiting = verdicts(take(), take({ checks: null }));
  assert.equal(waiting.Ending, null); assert.equal(waiting['Main point'], null);
  assert.equal(verdicts(take(), take({ checks: { point: null, reason: null, finished: true } }))['Main point'], null);
});
test('finding a main point beats not having one', () => {
  assert.equal(verdicts(take({ checks: { point: 'missing', reason: true, finished: true } }), take())['Main point'], 'better');
});
