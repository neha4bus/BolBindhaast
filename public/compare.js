// Compares two takes on one topic. Small differences count as "same", so noise is never sold as progress.
import { PACE } from './metrics.js';

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const outside = (v, low, high) => Math.max(low - v, v - high, 0); // how far from a comfortable range
const lower = (a, b, noise) => (Math.abs(a - b) < noise ? 'same' : b < a ? 'better' : 'worse');
const yes = (a, b) => (a === b ? 'same' : b ? 'better' : 'worse');

export const fillersPerMinute = (take) => take.metrics.fillers / (take.metrics.span / 60);

// take: { metrics, seconds, limits, checks }. checks is null until the coach has replied:
// { point: seconds | 'missing' | null, reason: true | false | null, finished }, null meaning "could not tell".
export function compare(first, last) {
  const [a, b] = [first.metrics, last.metrics];
  const [ca, cb] = [first.checks, last.checks];
  const rows = [];
  const add = (name, left, right, verdict) => rows.push({ name, left, right, verdict });

  const [fa, fb] = [fillersPerMinute(first), fillersPerMinute(last)];
  add('Fillers a minute', fa.toFixed(1), fb.toFixed(1), lower(fa, fb, 1));

  const pause = (s) => (s ? `${s.toFixed(1)}s` : 'none');
  add('Longest pause', pause(a.longestPause), pause(b.longestPause), lower(a.longestPause, b.longestPause, 0.4));

  add('Words a minute', String(a.wpm), String(b.wpm),
    lower(outside(a.wpm, PACE.slow, PACE.fast), outside(b.wpm, PACE.slow, PACE.fast), 8));

  const off = (t) => outside(t.seconds, t.limits.green, t.limits.red + 1);
  add('Time', clock(first.seconds), clock(last.seconds), lower(off(first), off(last), 3));

  // These three rest on the coach's reading, so they wait for it.
  const known = (check) => Boolean(ca && cb) && ca[check] !== null && cb[check] !== null;
  const show = (c, check, text) => (!c ? 'not checked' : c[check] === null ? 'unsure' : text(c[check]));
  const point = (v) => (v === 'missing' ? 'not clear' : `at ${Math.round(v)}s`);
  add('Main point', show(ca, 'point', point), show(cb, 'point', point), !known('point') ? null
    : ca.point === 'missing' || cb.point === 'missing' ? yes(ca.point !== 'missing', cb.point !== 'missing')
      : lower(ca.point, cb.point, 2));
  const reason = (v) => (v ? 'given' : 'missing');
  add('Reason or example', show(ca, 'reason', reason), show(cb, 'reason', reason), known('reason') ? yes(ca.reason, cb.reason) : null);
  if (ca?.ideas && cb?.ideas && ca.ideas.total === cb.ideas.total) {
    const of = (i) => `${i.reached} of ${i.total}`;
    add('Ideas that reached English', of(ca.ideas), of(cb.ideas), lower(-ca.ideas.reached, -cb.ideas.reached, 1));
  }
  const ending = (v) => (v ? 'clear' : 'trailed off');
  add('Ending', show(ca, 'finished', ending), show(cb, 'finished', ending), known('finished') ? yes(ca.finished, cb.finished) : null);

  return { rows, headline: headline(rows) };
}

function list(rows, verdict) {
  const names = rows.filter((r) => r.verdict === verdict).map((r) => r.name.toLowerCase());
  if (names.length > 3) return `${names.length} of ${rows.length} things`; // short enough to say aloud
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function headline(rows) {
  const better = list(rows, 'better');
  const worse = list(rows, 'worse');
  if (better && worse) return `You improved on ${better}, and slipped on ${worse}.`;
  if (better) return `You improved on ${better}. Nothing slipped.`;
  if (worse) return `This one slipped on ${worse}. That happens. Try once more.`;
  return 'About the same as your first take. Pick one thing to change, then go again.';
}
