// Serves the page and passes audio to Sarvam, so the API key never reaches the browser.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describeReply, messages, parseFeedback, SCHEMA } from './coach.js';
import { createLimits, LimitError, wavSeconds } from './limits.js';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
if (existsSync(at('.env'))) {
  for (const line of readFileSync(at('.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/\s+#.*$/, '').replace(/^(["'])(.*)\1$/, '$2');
    }
  }
}

const KEY = process.env.SARVAM_API_KEY || '';
const BASE = process.env.SARVAM_BASE_URL || 'https://api.sarvam.ai';
const PORT = Number(process.env.PORT) || 3000;
const VOICE = process.env.COACH_VOICE || 'aparna_en_companion'; // any bulbul:v4-flash voice
const ON_RENDER = process.env.RENDER === 'true'; // Render sets this itself
const HOST = process.env.HOST || (ON_RENDER ? '0.0.0.0' : '127.0.0.1');
const whole = (name, fallback) => (/^\d+$/.test(process.env[name] || '') ? Number(process.env[name]) : fallback);
const LOCAL = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
const JUDGE_CODE = process.env.JUDGE_CODE || '';
const limits = createLimits({
  on: process.env.LIMITS ? process.env.LIMITS !== 'off' : !LOCAL, // always on once other people can reach the app
  speeches: whole('LIMIT_PER_VISITOR', 6), total: whole('LIMIT_PER_DAY', 100),
  judgeSpeeches: whole('LIMIT_PER_JUDGE', 40), judgeTotal: whole('LIMIT_JUDGES_PER_DAY', 100),
  judgeCode: JUDGE_CODE,
});
const PROXIES = whole('PROXIES', 0); // how many of your host's proxies sit in front of this server

const safeDecode = (v) => { try { return decodeURIComponent(v || ''); } catch { return ''; } };

function visitor(req) {
  // Only the entries added by your own host can be trusted, so count from the right.
  const chain = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  // Render's edge sets True-Client-IP itself, and lets visitors add their own X-Forwarded-For entries.
  const address = (ON_RENDER && req.headers['true-client-ip']) || (PROXIES && chain.at(-PROXIES)) || req.socket.remoteAddress;
  return limits.who(address, safeDecode(req.headers['x-judge-code']));
}
const MAX_BYTES = 2 * 1024 * 1024; // 30 s of 16 kHz mono WAV is just under 1 MB
const THINK_LANGS = new Set(['mr-IN', 'hi-IN', 'gu-IN', 'kn-IN', 'ta-IN', 'te-IN', 'bn-IN']);
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/audio.js': ['audio.js', 'text/javascript; charset=utf-8'],
  '/topics.js': ['topics.js', 'text/javascript; charset=utf-8'],
  '/compare.js': ['compare.js', 'text/javascript; charset=utf-8'],
  '/ideas.js': ['ideas.js', 'text/javascript; charset=utf-8'],
  '/timeline.js': ['timeline.js', 'text/javascript; charset=utf-8'],
  '/myna.js': ['myna.js', 'text/javascript; charset=utf-8'],
  '/metrics.js': ['metrics.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

class AppError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  try { return JSON.parse((await readBody(req)).toString('utf8')) || {}; } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(400, 'The app sent something unreadable. Reload the page.');
  }
}

async function readAudio(req) {
  const audio = await readBody(req);
  const seconds = wavSeconds(audio);
  if (seconds === null) throw new AppError(400, 'That recording is in the wrong format. Reload the page and record again.');
  if (seconds > 30) throw new AppError(413, 'That piece of audio is too long.');
  return audio;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new AppError(413, 'That recording is too long. Keep it under 30 seconds.');
    chunks.push(chunk);
  }
  if (!size) throw new AppError(400, 'The recording was empty. Record it again.');
  return Buffer.concat(chunks);
}

// Visitors cannot fix a key or credits, so online they get a plain message. The details go to the server log.
const RESTING = 'The coach is not available right now. Please try again later. You can still see the sample result.';
const forOwner = (message) => (LOCAL ? message : RESTING);

const SARVAM_ERRORS = {
  402: forOwner('Your Sarvam account is out of credits. Add credits in the Sarvam dashboard.'),
  401: forOwner('Sarvam rejected the API key. Check SARVAM_API_KEY in your .env file, then restart.'),
  403: forOwner('Sarvam rejected the API key. Check SARVAM_API_KEY in your .env file, then restart.'),
  429: 'The coach is very busy. Wait a minute, then try again.',
};

async function callSarvam(path, { headers = {}, body, on400 }) {
  let r;
  try {
    r = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'api-subscription-key': KEY, ...headers },
      body,
      signal: AbortSignal.timeout(45000),
    });
    if (r.ok) return await r.json();
  } catch {
    throw new AppError(504, LOCAL ? 'Could not reach Sarvam. Check your internet connection and try again.' : 'The coach took too long to answer. Try again in a minute.');
  }
  console.error(`Sarvam ${r.status} ${path}:`, (await r.text()).slice(0, 500));
  throw new AppError(502, (r.status === 400 && on400) || SARVAM_ERRORS[r.status] || 'Sarvam had a problem. Try again in a minute.');
}

const json = (path, data, on400) => callSarvam(path, {
  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), on400,
});

async function speechToText(audio, fields) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/wav' }), 'take.wav');
  form.append('model', 'saaras:v4');
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return callSarvam('/speech-to-text', {
    body: form, on400: 'Sarvam could not read this recording. Record it again, for less than 30 seconds.',
  });
}

async function think(req, url) {
  const lang = url.searchParams.get('lang') || 'mr-IN';
  if (!THINK_LANGS.has(lang)) throw new AppError(400, 'That language is not supported here.');
  const audio = await readAudio(req);
  const giveBack = limits.take('thought', visitor(req));
  // codemix keeps English words in English, which is how people really think aloud.
  const [own, english] = await Promise.all([
    speechToText(audio, { mode: 'codemix', language_code: lang }),
    speechToText(audio, { mode: 'translate', language_code: lang }),
  ]).catch((e) => { giveBack(); throw e; });
  return { original: own.transcript || '', english: english.transcript || '' };
}

async function english(req) {
  const audio = await readAudio(req);
  const piece = limits.addPiece(req.headers['x-speech'], visitor(req), wavSeconds(audio));
  // verbatim keeps "um" and "uh"; word timing lets us measure pauses and pace.
  const r = await speechToText(audio, {
    mode: 'verbatim', language_code: 'en-IN', timestamp_granularity: 'word',
  }).catch((e) => { piece.failed(); throw e; });
  piece.ok();
  return { transcript: r.transcript || '', words: Array.isArray(r.words) ? r.words : [] };
}

const field = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

async function coach(req) {
  const data = await readJson(req);
  const input = { topic: field(data.topic, 200), transcript: field(data.transcript, 5000), thought: field(data.thought, 2000), aim: field(data.aim, 60),
    original: field(data.original, 2000),
    knownIdeas: (Array.isArray(data.knownIdeas) ? data.knownIdeas : []).slice(0, 5)
      .map((i) => ({ idea: field(i?.idea, 100), own_words: field(i?.own, 150), thought_quote: field(i?.thoughtQuote, 150) })).filter((i) => i.idea) };
  if (!input.transcript) throw new AppError(400, 'There is no answer to coach yet. Record one in English.');
  limits.coachSpeech(field(data.speech, 60), visitor(req));
  const strict = { type: 'json_schema', json_schema: { name: 'coach_feedback', strict: true, schema: SCHEMA } };
  // A little reasoning first. If that reply is unusable, turn reasoning off, then also ask for plain JSON.
  for (const [reasoning_effort, response_format] of [['low', strict], [null, strict], [null, { type: 'json_object' }]]) {
    const r = await json('/v1/chat/completions', {
      model: 'sarvam-105b',
      messages: messages(input, response_format !== strict),
      reasoning_effort,
      temperature: 0.4,
      max_tokens: 3000,
      response_format,
    });
    const feedback = parseFeedback(r.choices?.[0]?.message?.content);
    if (feedback) return feedback;
    console.error('Coach reply was unusable:', describeReply(r));
  }
  throw new AppError(502, 'The coach’s reply came back incomplete. Ask again.');
}

const spoken = new Map(); // saved clips, so repeated lines are not paid for twice
async function speak(req) {
  const data = await readJson(req);
  const text = field(data.text, 1200);
  const language_code = data.language === 'mr-IN' ? 'mr-IN' : 'en-IN';
  const pace = data.slow === true ? 0.8 : 1;
  if (!text) throw new AppError(400, 'There is nothing to say.');
  const key = `${language_code}|${pace}|${text}`;
  if (!spoken.has(key)) { // a line that is already saved costs nothing, so it is never limited
    const giveBack = limits.take('voice', visitor(req));
    const r = await json('/text-to-speech', {
      text, language_code, pace, model: 'bulbul:v4-flash', speaker: VOICE,
      speech_sample_rate: 24000, output_audio_codec: 'mp3',
    }, LOCAL ? 'Sarvam could not speak this. If you changed COACH_VOICE, check the voice name.' : 'The coach could not say this aloud. You can still read it.').catch((e) => { giveBack(); throw e; });
    if (!r.audios?.[0]) throw new AppError(502, 'Sarvam sent no audio. Try again.');
    if (spoken.size >= 200) spoken.delete(spoken.keys().next().value);
    spoken.set(key, Buffer.from(r.audios[0], 'base64'));
  }
  return spoken.get(key);
}

// Asked for just before recording, so nobody speaks for two minutes and then hears "no turns left".
async function begin(req) {
  await readJson(req);
  const who = visitor(req);
  const speech = limits.startSpeech(who);
  return { speech, left: limits.left(who) };
}

const API = { '/api/start': begin, '/api/think': think, '/api/english': english, '/api/coach': coach, '/api/speak': speak };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'POST' && Object.hasOwn(API, url.pathname)) {
      if (req.headers['sec-fetch-site'] === 'cross-site') throw new AppError(403, 'Open BolBindhaast itself to use it.');
      if (!KEY) throw new AppError(503, forOwner('No Sarvam key yet. Add SARVAM_API_KEY to your .env file, then restart.'));
      const out = await API[url.pathname](req, url);
      if (!Buffer.isBuffer(out)) return send(res, 200, out);
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' });
      return res.end(out);
    }
    if (req.method === 'GET' && url.pathname === '/api/usage') {
      const who = visitor(req);
      return send(res, 200, { left: limits.left(who), judge: who.role === 'judge' });
    }
    if (req.method === 'GET' && FILES[url.pathname]) {
      const [name, type] = FILES[url.pathname];
      const body = await readFile(at(`public/${name}`));
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      return res.end(body);
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    const known = e instanceof AppError || e instanceof LimitError;
    if (!known) console.error(e);
    send(res, known ? e.status : 500, { error: known ? e.message : LOCAL ? 'Something broke on the server. Check the terminal.' : 'Something went wrong. Try again in a minute.' });
  }
}).listen(PORT, HOST, () => {
  console.log(`BolBindhaast is running at http://localhost:${PORT}`);
  if (!limits.on) console.log('Usage limits are off, because only this computer can reach the app.');
  if (JUDGE_CODE && JUDGE_CODE.length < 12) console.log('JUDGE_CODE is ignored: make it at least 12 characters.');
  if (!KEY) console.log('No SARVAM_API_KEY found. The sample works; recording needs a key in .env.');
});
