// Daily limits, so visitors cannot spend all your Sarvam credits.
// Counts live in memory and start again at midnight India time, or when the server restarts.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

const HOUR = 3600e3;
const MAX_SECONDS = 160; // one speech: 2:30, plus a little slack
const MAX_TRIES = 24; // pieces of one speech, including pieces sent again after a failure
const MAX_COACH = 3; // times one speech can be coached
const MAX_VISITORS = 20000;

const sha = (v) => createHash('sha256').update(String(v)).digest();
export const indiaDay = (ms) => new Date(ms + 5.5 * HOUR).toISOString().slice(0, 10);

export class LimitError extends Error {
  constructor(message, status = 429) { super(message); this.status = status; }
}

// Each visitor's address is kept only as a scrambled value that changes when the server restarts.
const salt = randomBytes(16);
export function visitorKey(address) {
  let ip = String(address || 'unknown').replace(/^::ffff:(?=\d+\.)/, '');
  // One home or phone usually owns a whole /64 block of IPv6 addresses.
  if (ip.includes(':')) {
    const [head, tail] = ip.split('::');
    const left = head ? head.split(':') : [];
    const right = tail ? tail.split(':') : [];
    const full = ip.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
    ip = full.slice(0, 4).map((h) => h.replace(/^0+(?=.)/, '').toLowerCase()).join(':');
  }
  return createHash('sha256').update(salt).update(ip).digest('hex').slice(0, 24);
}

export function createLimits({ on, speeches = 6, total = 100, judgeSpeeches = 40, judgeTotal = 100, judgeCode = '', now = Date.now }) {
  // Thoughts and voice clips follow the speech limits, so there is only one number to think about.
  const plan = (each, all) => ({ speech: [each, all], thought: [each * 2, all * 2], voice: [each * 10, all * 10] });
  const plans = { visitor: plan(speeches, total), judge: plan(judgeSpeeches, judgeTotal) };
  const code = judgeCode.length >= 12 ? sha(judgeCode) : null;
  const open = new Map(); // speeches in progress
  let day = ''; let used = new Map(); let totals = {};

  const roll = () => {
    const today = indiaDay(now());
    if (today !== day) { day = today; used = new Map(); totals = { visitor: {}, judge: {} }; }
    for (const [id, s] of open) if (now() - s.at > HOUR) open.delete(id);
  };
  const messages = {
    speech: (n) => `You’ve done your ${n} speeches for today. छान! New ones open at midnight, India time.`,
    thought: () => 'You’ve used today’s think-aloud turns. You can still speak in English.',
    voice: () => 'The coach’s voice is resting for today. You can still read everything.',
  };
  const ALL_USED = 'BolBindhaast has reached its limit for today. It opens again at midnight, India time. You can still see the sample result.';

  // Takes one turn, and returns a function that gives it back if Sarvam fails.
  function take(kind, who) {
    if (!on) return () => {};
    roll();
    const [each, all] = plans[who.role][kind];
    const id = `${who.role}:${who.key}`;
    const mine = used.get(id) || {};
    const sum = totals[who.role];
    if ((mine[kind] || 0) >= each) throw new LimitError(messages[kind](each));
    if ((sum[kind] || 0) >= all || (!used.has(id) && used.size >= MAX_VISITORS)) throw new LimitError(kind === 'speech' ? ALL_USED : messages[kind](each));
    mine[kind] = (mine[kind] || 0) + 1; used.set(id, mine);
    sum[kind] = (sum[kind] || 0) + 1;
    let back = false;
    return () => { if (!back) { back = true; mine[kind] -= 1; sum[kind] -= 1; } };
  }

  const find = (id, who) => {
    const s = open.get(id);
    if (!s || s.key !== who.key || s.role !== who.role) throw new LimitError('This speech has expired. Record it again.', 410);
    return s;
  };

  return {
    on,
    who(address, sentCode) {
      const judge = code !== null && typeof sentCode === 'string' && sentCode.length <= 200 && timingSafeEqual(sha(sentCode), code);
      return { key: visitorKey(address), role: judge ? 'judge' : 'visitor' };
    },
    left(who) {
      if (!on) return null;
      roll();
      const [each, all] = plans[who.role].speech;
      return Math.max(0, Math.min(each - (used.get(`${who.role}:${who.key}`)?.speech || 0), all - (totals[who.role].speech || 0)));
    },
    take,
    startSpeech(who) {
      take('speech', who); roll();
      const id = randomUUID();
      if (on) open.set(id, { ...who, at: now(), seconds: 0, tries: 0, heard: false, coached: 0 });
      return id;
    },
    // Call before sending a piece of a speech. Returns { ok, failed } to report how it went.
    addPiece(id, who, seconds) {
      if (!on) return { ok() {}, failed() {} };
      const s = find(id, who);
      if (s.seconds + seconds > MAX_SECONDS || s.tries >= MAX_TRIES) throw new LimitError('That speech is too long. Keep it under 2 minutes 30 seconds.', 413);
      s.seconds += seconds; s.tries += 1;
      return { ok() { s.heard = true; }, failed() { s.seconds -= seconds; } };
    },
    coachSpeech(id, who) {
      if (!on) return;
      const s = find(id, who);
      if (!s.heard) throw new LimitError('There is no speech to coach yet. Record one first.', 400);
      if (s.coached >= MAX_COACH) throw new LimitError('The coach has already looked at this speech. Record another take.');
      s.coached += 1;
    },
  };
}

// The app always sends 16 kHz mono WAV. Checking it here stops anyone sending hours of squashed audio.
export function wavSeconds(b) {
  const good = b.length > 44 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 16) === 'WAVEfmt '
    && b.readUInt32LE(16) === 16 && b.readUInt16LE(20) === 1 && b.readUInt16LE(22) === 1
    && b.readUInt32LE(24) === 16000 && b.readUInt16LE(34) === 16 && b.toString('latin1', 36, 40) === 'data';
  return good ? (b.length - 44) / 32000 : null;
}
