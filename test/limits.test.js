import test from 'node:test';
import assert from 'node:assert/strict';
import { createLimits, indiaDay, visitorKey, wavSeconds } from '../limits.js';

const CODE = 'a-long-judge-code';
const make = (o = {}) => { const clock = { t: Date.parse('2026-12-27T06:00:00Z') }; return { clock, l: createLimits({ on: true, speeches: 2, total: 3, judgeSpeeches: 5, judgeTotal: 5, judgeCode: CODE, now: () => clock.t, ...o }) }; };

test('each visitor has a limit, and so does everyone together', () => {
  const { l } = make(); const [a, b, c] = ['1.1.1.1', '2.2.2.2', '3.3.3.3'].map((ip) => l.who(ip));
  l.startSpeech(a); l.startSpeech(a);
  assert.throws(() => l.startSpeech(a), /your 2 speeches/); assert.equal(l.left(b), 1);
  l.startSpeech(b); assert.throws(() => l.startSpeech(c), /limit for today/); assert.equal(l.left(c), 0);
});
test('judges have their own turns; a wrong, empty or short code does not work', () => {
  const { l } = make(); for (const ip of ['1.1.1.1', '1.1.1.1', '2.2.2.2']) l.startSpeech(l.who(ip));
  assert.equal(l.left(l.who('3.3.3.3', CODE)), 5);
  for (const bad of ['', undefined, 'wrong', `${CODE}x`]) assert.equal(l.who('1.1.1.1', bad).role, 'visitor');
  assert.equal(make({ judgeCode: 'short' }).l.who('1.1.1.1', 'short').role, 'visitor');
  assert.equal(make({ judgeCode: '' }).l.who('1.1.1.1', '').role, 'visitor');
});
test('turns come back at midnight in India, and a speech across midnight still works', () => {
  const { l, clock } = make(); const a = l.who('1.1.1.1');
  clock.t = Date.parse('2026-12-27T18:29:00Z'); l.startSpeech(a); const id = l.startSpeech(a); assert.equal(l.left(a), 0);
  clock.t += 2 * 60e3; assert.equal(l.left(a), 2); l.addPiece(id, a, 20).ok(); l.coachSpeech(id, a);
  assert.equal(indiaDay(clock.t), '2026-12-28');
});
test('one speech cannot carry endless audio or coaching, and belongs to one visitor', () => {
  const { l } = make(); const a = l.who('1.1.1.1'); const id = l.startSpeech(a);
  assert.throws(() => l.coachSpeech(id, a), /no speech/);
  for (let i = 0; i < 5; i++) l.addPiece(id, a, 30).ok();
  assert.throws(() => l.addPiece(id, a, 30), /too long/);
  for (let i = 0; i < 3; i++) l.coachSpeech(id, a);
  assert.throws(() => l.coachSpeech(id, a), /already/);
  assert.throws(() => l.addPiece(id, l.who('2.2.2.2'), 1), /expired/); assert.throws(() => l.addPiece('made-up', a, 1), /expired/);
});
test('a failed piece can be sent again without losing time; a failed turn is given back once', () => {
  const { l } = make(); const a = l.who('1.1.1.1'); const id = l.startSpeech(a);
  for (let i = 0; i < 10; i++) l.addPiece(id, a, 30).failed();
  l.addPiece(id, a, 30).ok();
  const back = Array.from({ length: 4 }, () => l.take('thought', a)); assert.throws(() => l.take('thought', a), /think-aloud/);
  back[0](); back[0](); l.take('thought', a); assert.throws(() => l.take('thought', a));
});
test('addresses in one IPv6 home block count as one visitor', () => {
  assert.equal(visitorKey('2001:db8:1:2:aaaa::1'), visitorKey('2001:0db8:1:2::9'));
  assert.notEqual(visitorKey('2001:db8:1:2::1'), visitorKey('2001:db8:1:3::1'));
  assert.equal(visitorKey('::ffff:1.2.3.4'), visitorKey('1.2.3.4'));
});
test('limits off means no limits', () => {
  const { l } = make({ on: false }); const a = l.who('1.1.1.1');
  for (let i = 0; i < 20; i++) l.startSpeech(a); assert.equal(l.left(a), null); l.addPiece('', a, 500).ok(); l.coachSpeech('', a);
});
test('only real 16 kHz mono WAV is accepted', () => {
  const b = Buffer.alloc(44 + 32000); b.write('RIFF', 0); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt16LE(16, 34); b.write('data', 36);
  assert.equal(wavSeconds(b), 1); b.writeUInt32LE(8000, 24); assert.equal(wavSeconds(b), null); assert.equal(wavSeconds(Buffer.from('OggS')), null);
});
