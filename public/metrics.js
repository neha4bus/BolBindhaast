// All measurement happens here, in plain code. No language model guesses any number.
export const PAUSE_SECONDS = 0.7;
export const PACE = { slow: 110, fast: 165 }; // words per minute: a rule of thumb, adjust to taste

const FILLER = /^(u+m+|u+h+|e+r+m*|h+m+|m{2,}|a+h+|uh-?huh|mhanje|matlab)$/;
// These can be normal words, so they are flagged for you to judge, never counted as fillers.
const MAYBE = [['you', 'know'], ['i', 'mean'], ['sort', 'of'], ['kind', 'of'],
  ['like'], ['basically'], ['actually'], ['literally'], ['so']];
const OK_TWICE = new Set(['that', 'had', 'very', 'no', 'yes', 'really', 'bye']);

const clean = (t) => String(t).toLowerCase().replace(/’/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');

// Seconds from the first word to a quoted phrase, or null if those words were never said.
// This is how the app checks the coach: a quote that is not in the recording is not shown.
export function findQuote(words, quote) {
  const said = words.filter((w) => w.kind !== 'filler');
  const want = String(quote || '').split(/\s+/).map(clean).filter((k) => k && !FILLER.test(k));
  if (!want.length) return null;
  const i = said.findIndex((_, n) => want.every((k, j) => said[n + j]?.key === k));
  return i < 0 ? null : Math.max(0, said[i].start - words[0].start);
}

export function analyse(rawWords) {
  const words = (rawWords || [])
    .filter((w) => w && clean(w.text) && Number.isFinite(w.start) && Number.isFinite(w.end))
    .map((w) => ({ text: String(w.text).trim(), key: clean(w.text), start: w.start, end: w.end, kind: null, pauseBefore: 0 }))
    .sort((a, b) => a.start - b.start);
  if (!words.length) return null;

  words.forEach((w, i) => {
    if (FILLER.test(w.key)) w.kind = 'filler';
    if (!i) return;
    const gap = w.start - words[i - 1].end;
    if (gap >= PAUSE_SECONDS) w.pauseBefore = gap;
  });

  // Repeats are checked with fillers removed, so "I um I think" still counts.
  const spoken = words.filter((w) => w.kind !== 'filler');
  spoken.forEach((w, i) => {
    if (i && w.key === spoken[i - 1].key && !OK_TWICE.has(w.key)) w.kind = 'repeat';
  });
  for (let i = 0; i < words.length; i++) {
    const hit = MAYBE.find((p) => p.every((k, j) => words[i + j]?.key === k && !words[i + j].kind));
    if (hit) { hit.forEach((_, j) => { words[i + j].kind = 'maybe'; }); i += hit.length - 1; }
  }

  const span = words.at(-1).end - words[0].start;
  const pauses = words.filter((w) => w.pauseBefore).map((w) => w.pauseBefore);
  const count = (kind) => words.filter((w) => w.kind === kind).length;
  const enough = spoken.length >= 8 && span >= 4;
  const m = {
    words, span,
    wordCount: spoken.length,
    fillers: count('filler'),
    repeats: count('repeat'),
    maybes: count('maybe'),
    pauses: pauses.length,
    longestPause: pauses.length ? Math.max(...pauses) : 0,
    wpm: enough ? Math.round(spoken.length / (span / 60)) : null,
  };
  m.tip = tip(m);
  return m;
}

function tip(m) {
  if (m.wpm === null) return 'That take was short. Speak for at least 10 seconds to get a useful reading.';
  if (m.fillers >= 3) return 'When you feel an “um” coming, close your mouth and breathe. A silent second sounds confident.';
  if (m.longestPause >= 2) return `Your longest pause was ${m.longestPause.toFixed(1)} seconds. Decide your last sentence before you start, so you always know where you are heading.`;
  if (m.wpm > PACE.fast) return 'You are speaking fast. Stop for one beat after each full sentence.';
  if (m.repeats >= 2) return 'You restarted some words. Finish the sentence you began, even if it is not perfect.';
  if (m.wpm < PACE.slow) return 'Your pace is slow. Use shorter sentences, with one idea in each.';
  return 'Clean take. Keep that pace, and pause just before the line that matters most.';
}
