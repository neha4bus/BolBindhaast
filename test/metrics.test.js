import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse } from '../public/metrics.js';

// "word" = 0.3 s; a number = extra silence in seconds
function take(...items) {
  let t = 0.5; const out = [];
  for (const i of items) {
    if (typeof i === 'number') { t += i; continue; }
    out.push({ text: i, start: t, end: t + 0.3 }); t += 0.4;
  }
  return out;
}

test('counts fillers through punctuation and capitals', () => {
  const m = analyse(take('Um,', 'I', 'uh', 'think', 'Ummm...', 'yes', 'hmm'));
  assert.equal(m.fillers, 4); assert.equal(m.wordCount, 3);
});
test('ordinary words are flagged, not counted as fillers', () => {
  const m = analyse(take('I', 'like', 'you', 'know', 'mangoes'));
  assert.equal(m.fillers, 0); assert.equal(m.maybes, 3);
});
test('finds only pauses over the threshold', () => {
  const m = analyse(take('one', 0.4, 'two', 1.4, 'three'));
  assert.equal(m.pauses, 1); assert.ok(Math.abs(m.longestPause - 1.5) < 1e-9);
});
test('finds repeats across a filler, allows normal doubles', () => {
  assert.equal(analyse(take('I', 'um', 'I', 'went')).repeats, 1);
  assert.equal(analyse(take('very', 'very', 'good')).repeats, 0);
});
test('pace counts real words over the time spoken', () => {
  const m = analyse(Array.from({ length: 20 }, (_, i) => ({ text: `w${i}`, start: i * 0.5, end: i * 0.5 + 0.5 })));
  assert.equal(m.wpm, 120);
});
test('short takes get no pace, silence gets no result', () => {
  assert.equal(analyse(take('hello', 'there')).wpm, null);
  assert.equal(analyse([]), null); assert.equal(analyse(undefined), null);
});
