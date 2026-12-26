import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse } from '../public/metrics.js';
import { checkIdeas, contains, ideasLine } from '../public/ideas.js';
import { loudness } from '../public/timeline.js';
import { messages, parseFeedback } from '../coach.js';

const { words } = analyse('I moved the launch because testing was late'.split(' ').map((text, i) => ({ text, start: i, end: i + 0.5 })));
const said = { original: 'आपण launch पुढे ढकलूया, customers महत्त्वाचे आहेत.', thought: 'Let us move the launch. Customers matter.', words };
const idea = (o) => ({ idea: 'Move the launch', ownWords: 'launch पुढे ढकलूया', thoughtQuote: 'move the launch', speechQuote: 'moved the launch', ...o });

test('a real idea with real words is marked as reached, with its time', () => {
  assert.deepEqual(checkIdeas([idea()], said).map((i) => [i.state, i.at, i.own]), [['reached', 1, 'launch पुढे ढकलूया']]);
});
test('missing is lost, but a wrong quote is only "unsure"', () => {
  assert.equal(checkIdeas([idea({ speechQuote: '' })], said)[0].state, 'lost');
  assert.equal(checkIdeas([idea({ speechQuote: 'I cancelled everything' })], said)[0].state, 'unsure');
});
test('an idea that was never in the thought is dropped, and so are repeats', () => {
  assert.equal(checkIdeas([idea({ ownWords: 'पगार वाढवा', thoughtQuote: 'raise the salaries' })], said).length, 0);
  assert.equal(checkIdeas([idea(), idea()], said).length, 1); assert.deepEqual(checkIdeas(undefined, said), []);
});
test('misquoted Marathi falls back to the English idea', () => assert.equal(checkIdeas([idea({ ownWords: 'चूक शब्द' })], said)[0].own, ''));
test('Marathi matching keeps vowel signs apart', () => { assert.ok(contains('मी आहे ना!', 'आहे ना')); assert.ok(!contains('मी आहे', 'मा')); });
test('the summary counts honestly', () => {
  const i = (state) => ({ state });
  assert.equal(ideasLine([i('reached'), i('lost'), i('lost')], 'Marathi'), '3 ideas in Marathi, 1 reached English.');
  assert.match(ideasLine([i('reached'), i('unsure')], 'Marathi'), /1 I could not check/); assert.match(ideasLine([i('reached'), i('reached')], 'Hindi'), /All 2/);
});
test('loudness follows the sound, and silence stays flat', () => {
  const pcm = new Float32Array(6000); pcm.fill(0.5, 3000); const l = loudness(pcm, 10);
  assert.equal(l[0], 0); assert.equal(l[9], 1); assert.ok(loudness(new Float32Array(1000), 10).every((v) => v === 0));
});
test('ideas survive the round trip to the coach', () => {
  const base = { main_point_quote: '', reason_quote: '', finished: true, strength: 's', fix: 'f', left_out: '', phrases: [], clearer: 'c' };
  assert.equal(parseFeedback(JSON.stringify({ ...base, ideas: [{ idea: 'a', own_words: 'b', thought_quote: 'c', speech_quote: '' }, { idea: 'broken' }] })).ideas.length, 1);
  assert.deepEqual(parseFeedback(JSON.stringify(base)).ideas, []); assert.equal(JSON.parse(messages({ topic: 't', transcript: 'x' })[1].content).known_ideas, null);
});
