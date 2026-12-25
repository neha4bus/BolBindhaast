import test from 'node:test';
import assert from 'node:assert/strict';
import { join, split } from '../public/audio.js';
import { LENGTHS, light, TOPICS } from '../public/topics.js';

test('short speech stays whole; long speech is cut in silence and nothing is lost', () => {
  const rate = 1000;
  assert.equal(split(new Float32Array(29 * rate), rate).length, 1);
  const pcm = new Float32Array(150 * rate).fill(0.5);
  for (const s of [22, 47, 70, 95, 120, 145]) pcm.fill(0, s * rate, (s + 0.5) * rate);
  const pieces = split(pcm, rate);
  assert.equal(pieces.reduce((n, p) => n + p.pcm.length, 0), pcm.length);
  for (const p of pieces) assert.ok(p.pcm.length / rate <= 29.5 && p.pcm.length / rate >= 1);
  for (const p of pieces.slice(1)) assert.equal(pcm[Math.round(p.offset * rate)], 0);
});
test('word times go back on one timeline', () => {
  const r = join([{ offset: 0 }, { offset: 25 }], [{ transcript: 'one', words: [{ text: 'one', start: 1, end: 2 }] }, { transcript: 'two', words: [{ text: 'two', start: 1, end: 2 }] }]);
  assert.equal(r.transcript, 'one two'); assert.equal(r.words[1].start, 26);
});
test('lights change on time', () => {
  assert.deepEqual([59, 60, 90, 120].map((s) => light(s, LENGTHS.full)), ['none', 'green', 'yellow', 'red']);
});
test('topics are unique', () => assert.equal(new Set(TOPICS).size, TOPICS.length));
