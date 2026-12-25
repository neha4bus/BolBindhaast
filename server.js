// Serves the page and passes audio to Sarvam, so the API key never reaches the browser.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BYTES = 2 * 1024 * 1024; // 30 s of 16 kHz mono WAV is just under 1 MB
const THINK_LANGS = new Set(['mr-IN', 'hi-IN', 'gu-IN', 'kn-IN', 'ta-IN', 'te-IN', 'bn-IN']);
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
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

const SARVAM_ERRORS = {
  400: 'Sarvam could not read this recording. Record it again, for less than 30 seconds.',
  402: 'Your Sarvam account is out of credits. Add credits in the Sarvam dashboard.',
  401: 'Sarvam rejected the API key. Check SARVAM_API_KEY in your .env file, then restart.',
  403: 'Sarvam rejected the API key. Check SARVAM_API_KEY in your .env file, then restart.',
  429: 'Too many requests to Sarvam. Wait a minute, then record again.',
};

async function speechToText(audio, fields) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/wav' }), 'take.wav');
  form.append('model', 'saaras:v4');
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  let r;
  try {
    r = await fetch(`${BASE}/speech-to-text`, {
      method: 'POST',
      headers: { 'api-subscription-key': KEY },
      body: form,
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    throw new AppError(504, 'Could not reach Sarvam. Check your internet connection and try again.');
  }
  if (!r.ok) {
    console.error(`Sarvam ${r.status} (${fields.mode}):`, (await r.text()).slice(0, 500));
    throw new AppError(502, SARVAM_ERRORS[r.status] || 'Sarvam had a problem. Try again in a minute.');
  }
  return r.json();
}

async function think(req, url) {
  const lang = url.searchParams.get('lang') || 'mr-IN';
  if (!THINK_LANGS.has(lang)) throw new AppError(400, 'That language is not supported here.');
  const audio = await readBody(req);
  // codemix keeps English words in English, which is how people really think aloud.
  const [own, english] = await Promise.all([
    speechToText(audio, { mode: 'codemix', language_code: lang }),
    speechToText(audio, { mode: 'translate', language_code: lang }),
  ]);
  return { original: own.transcript || '', english: english.transcript || '' };
}

async function english(req) {
  const audio = await readBody(req);
  // verbatim keeps "um" and "uh"; word timing lets us measure pauses and pace.
  const r = await speechToText(audio, {
    mode: 'verbatim', language_code: 'en-IN', timestamp_granularity: 'word',
  });
  return { transcript: r.transcript || '', words: Array.isArray(r.words) ? r.words : [] };
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'POST' && (url.pathname === '/api/think' || url.pathname === '/api/english')) {
      if (!KEY) throw new AppError(503, 'No Sarvam key yet. Add SARVAM_API_KEY to your .env file, then restart.');
      return send(res, 200, url.pathname === '/api/think' ? await think(req, url) : await english(req));
    }
    if (req.method === 'GET' && FILES[url.pathname]) {
      const [name, type] = FILES[url.pathname];
      const body = await readFile(at(`public/${name}`));
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      return res.end(body);
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    if (!(e instanceof AppError)) console.error(e);
    send(res, e.status || 500, { error: e instanceof AppError ? e.message : 'Something broke on the server. Check the terminal.' });
  }
}).listen(PORT, HOST, () => {
  console.log(`BolBindhaast is running at http://localhost:${PORT}`);
  if (!KEY) console.log('No SARVAM_API_KEY found. The sample works; recording needs a key in .env.');
});
