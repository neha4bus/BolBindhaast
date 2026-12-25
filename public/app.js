import { analyse, findQuote, PACE } from './metrics.js';
import { decode, join, split, wav } from './audio.js';
import { LENGTHS, light, TOPICS } from './topics.js';

const THINK_SECONDS = 15; // silent thinking time after a topic is drawn
const THOUGHT_MAX = 29; // think-aloud limit: one request to Sarvam
// Fixed, checked lines: the coach's Marathi is never left to a model.
const WELCOME = 'तू बोल बिनधास्त, मी आहे ना!';
const OPENERS = ['छान प्रयत्न!', 'मस्त, ऐकलं मी!', 'बरं, ऐकलं मी!'];
const RETRY = 'चल, पुन्हा एकदा!';
const SIGNALS = { none: '', green: 'Green: you have reached your time', yellow: 'Yellow: start closing', red: 'Red: finish your sentence' };

const $ = (s, el = document) => el.querySelector(s);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const el = (tag, text, className) => Object.assign(document.createElement(tag), { textContent: text, className: className || '' });
const explain = (e) => (e instanceof TypeError ? 'Could not reach the app. Is the server still running?'
  : e.name === 'EncodingError' ? 'That recording was too short. Record it again.' : e.message);

let topic = '';
let deck = [];
let welcomed = false;
let live = null; // { recorder, button, timer }
let busy = false;
let audioUrl = null;
let countdown = null;
let thought = ''; // what you meant, in English, for the current topic
let take = null; // the latest take, with its coaching
let run = 0; // goes up with every take, so late replies for an old one are ignored
const speakStep = $('.speak');
const length = () => LENGTHS[$('#length').value];

// ---------- the topic ----------
TOPICS.forEach((t) => $('#pick').append(new Option(t, t)));
$('#draw').onclick = () => {
  if (!deck.length) deck = TOPICS.filter((t) => t !== topic).sort(() => Math.random() - 0.5);
  setTopic(deck.pop());
};
$('#pick').onchange = (e) => { if (e.target.value) setTopic(e.target.value); };
$('#length').onchange = showAim;
function showAim() { $('#aim').textContent = `Aim for ${length().aim}. Watch the light, not the clock.`; }
showAim();

async function setTopic(text) {
  stopCountdown(); run += 1;
  topic = text; thought = '';
  $('#topic').textContent = text; $('#pick').value = text; $('#draw').textContent = 'Draw another topic';
  $('.think .out').hidden = true; $('#result').hidden = true; $('.steps').hidden = false;
  document.querySelectorAll('.step .status').forEach((s) => { s.textContent = ''; });
  document.querySelectorAll('.resend').forEach((b) => { b.hidden = true; });
  resetClock();
  const mine = run;
  if ($('#auto').checked) {
    const lines = welcomed ? [[text, 'en-IN']] : [[WELCOME, 'mr-IN'], [text, 'en-IN']];
    welcomed = true;
    await say(lines, { status: $('#topicStatus') });
  }
  if (mine === run && !live && !busy) startCountdown();
}

function startCountdown() {
  let left = THINK_SECONDS;
  const show = () => { $('.status', speakStep).textContent = `Think now. Recording starts in ${left} seconds.`; };
  show(); $('#hold').hidden = false;
  countdown = setInterval(() => {
    left -= 1;
    if (left > 0) return show();
    stopCountdown(); start(speakStep);
  }, 1000);
}
function stopCountdown() {
  if (countdown === null) return;
  clearInterval(countdown); countdown = null;
  $('#hold').hidden = true; $('.status', speakStep).textContent = '';
}
$('#hold').onclick = () => { stopCountdown(); $('.status', speakStep).textContent = 'Take your time. Press Start speaking when you are ready.'; };
// Never switch the microphone on while you are looking at something else.
document.addEventListener('visibilitychange', () => { if (document.hidden && countdown !== null) $('#hold').click(); });

// ---------- recording ----------
function refreshButtons() {
  for (const b of document.querySelectorAll('.rec')) b.disabled = busy || (live !== null && live.button !== b);
  // The coach stays quiet while you record, so the microphone hears only you.
  for (const id of ['#sample', '#draw', '#pick', '#length', '#hearCoach', '#hearClearer', '#hearSlow', '#again']) $(id).disabled = busy || live !== null;
}
for (const step of document.querySelectorAll('.step')) $('.rec', step).onclick = () => (live ? live.recorder.stop() : start(step));

function resetClock() { $('#clock').textContent = '0:00'; $('#signal').textContent = ''; speakStep.dataset.light = 'none'; }

async function start(step) {
  const isThink = step === $('.think');
  const button = $('.rec', step);
  const status = $('.status', step);
  const limits = length();
  stopCountdown(); stopVoice(); // or the microphone would record the coach
  run += 1; busy = true; refreshButtons();
  $('.resend', step).hidden = true;
  if (!isThink) resetClock();
  status.textContent = 'Waiting for your microphone';
  let stream;
  try {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('unsupported');
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    const label = button.textContent;
    const began = performance.now();
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      clearInterval(live.timer);
      stream.getTracks().forEach((t) => t.stop());
      button.textContent = label; button.classList.remove('live');
      if (!isThink) { speakStep.dataset.light = 'none'; $('#signal').textContent = ''; }
      live = null;
      finish(step, new Blob(chunks, { type: recorder.mimeType }), limits);
    };
    const tick = () => {
      const s = (performance.now() - began) / 1000;
      if (isThink) button.textContent = `Stop, ${Math.max(0, Math.ceil(THOUGHT_MAX - s))}s left`;
      else {
        $('#clock').textContent = clock(s);
        const now = light(s, limits);
        if (speakStep.dataset.light !== now) { speakStep.dataset.light = now; $('#signal').textContent = SIGNALS[now]; }
      }
      if (s >= (isThink ? THOUGHT_MAX : limits.stop) && recorder.state === 'recording') recorder.stop();
    };
    recorder.start();
    live = { recorder, button, timer: setInterval(tick, 200) };
    button.classList.add('live');
    if (!isThink) button.textContent = 'I’m done';
    tick();
    status.textContent = 'Listening';
  } catch (e) {
    stream?.getTracks().forEach((t) => t.stop());
    status.textContent = {
      NotAllowedError: 'The microphone is blocked. Allow it in your browser’s address bar, then try again.',
      NotFoundError: 'No microphone found. Plug one in, then try again.',
    }[e.name] || 'This browser could not start recording. Try Chrome, at http://localhost.';
  } finally { busy = false; refreshButtons(); }
}

async function sendAudio(path, pcm) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav(pcm) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

async function finish(step, recording, limits) {
  const status = $('.status', step);
  const isThink = step === $('.think');
  busy = true; refreshButtons();
  $('.resend', step).hidden = true;
  status.textContent = 'Listening back to what you said';
  let sent = false;
  try {
    if (isThink) $('.out', step).hidden = true;
    else {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      audioUrl = URL.createObjectURL(recording);
      $('audio', step).src = audioUrl; $('audio', step).hidden = false;
      $('#result').hidden = true;
    }
    const pcm = await decode(recording);
    const pieces = split(pcm);
    sent = true;
    if (isThink) {
      const data = await sendAudio(`/api/think?lang=${$('#lang').value}`, pieces[0].pcm);
      sent = false;
      if (!data.original && !data.english) throw new Error('No speech heard. Move closer to the microphone and record again.');
      $('#original').textContent = data.original;
      $('#original').lang = $('#lang').value;
      $('#translated').textContent = data.english;
      thought = data.english;
      $('.out', step).hidden = false;
    } else {
      const speech = join(pieces, await Promise.all(pieces.map((p) => sendAudio('/api/english', p.pcm))));
      sent = false;
      showResult({ ...speech, seconds: pcm.length / 16000, limits }, false);
      remember();
      askCoach();
    }
    status.textContent = '';
  } catch (e) {
    status.textContent = explain(e);
    // A good speech is not lost to a bad connection.
    if (sent) { $('.resend', step).hidden = false; $('.resend', step).onclick = () => finish(step, recording, limits); }
  } finally { busy = false; refreshButtons(); }
}

// ---------- the evaluation ----------
async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json()).error);
  return res;
}

async function askCoach() {
  const mine = run; const asked = take;
  $('#feedback').hidden = true; $('#askAgain').hidden = true;
  $('#opener').textContent = ''; $('#voiceStatus').textContent = '';
  if (asked.metrics.wpm === null) { $('#coachStatus').textContent = 'Speak for at least 10 seconds and I can coach what you said.'; return; }
  $('#coachStatus').textContent = 'Your coach is preparing your evaluation';
  try {
    const f = await (await post('/api/coach', { topic: asked.topic, transcript: asked.transcript, thought: asked.thought, aim: asked.limits.aim })).json();
    if (mine !== run) return;
    showCoach(f, OPENERS[run % OPENERS.length]);
    remember();
    if ($('#auto').checked) speakFeedback();
  } catch (e) {
    if (mine !== run) return;
    $('#coachStatus').textContent = explain(e);
    $('#askAgain').hidden = false;
    $('#askAgain').onclick = askCoach;
  }
}

function showCoach(f, opener) {
  const { words } = take.metrics;
  take.feedback = f; take.opener = opener;
  $('#coachStatus').textContent = '';
  $('#opener').textContent = opener;
  $('#strength').textContent = f.strength;
  $('#fix').textContent = f.fix;
  $('#leftOut').textContent = f.leftOut ? `From your first thought, you left out: ${f.leftOut}` : '';
  $('#clearer').textContent = f.clearer;
  const at = findQuote(words, f.mainPointQuote);
  const reason = findQuote(words, f.reasonQuote);
  const late = at !== null && at > take.limits.lateAfter;
  take.pointAt = at;
  // A quote we cannot find proves nothing either way, so that check is left out.
  const checks = [
    at === null ? !f.mainPointQuote && [false, 'Main point not clear', 'Say it in your first two sentences.']
      : [!late, late ? `Main point after ${Math.round(at)} seconds` : 'Main point came early', `“${f.mainPointQuote}”`],
    reason === null ? !f.reasonQuote && [false, 'No reason or example', 'Add one “because” or one short story.'] : [true, 'You backed it up', `“${f.reasonQuote}”`],
    f.finished ? [true, 'Clear ending', 'You finished the thought.'] : [false, 'It trailed off', 'At the yellow light, go back to your main point.'],
  ].filter(Boolean);
  $('#checks').replaceChildren(...checks.map(([ok, title, note]) => {
    const li = el('li', '', ok ? 'ok' : 'miss');
    li.append(el('strong', `${ok ? '✓' : '✗'} ${title}`), el('span', note)); return li;
  }));
  // Only correct words that were really said.
  const phrases = f.phrases.filter((p) => findQuote(words, p.said) !== null);
  $('#phrases').hidden = !phrases.length;
  $('#phrases ul').replaceChildren(...phrases.map((p) => {
    const li = el('li', '');
    li.append(el('span', `You said “${p.said}”`), el('strong', `Try “${p.better}”`)); return li;
  }));
  $('#feedback').hidden = false;
}

// ---------- the coach's voice ----------
const player = new Audio();
let voiceRun = 0;
function stopVoice() {
  voiceRun += 1; player.pause();
  $('#voiceStatus').textContent = ''; $('#topicStatus').textContent = '';
}

// Each language goes in its own request, in the same voice, so both are pronounced properly.
async function say(lines, { slow = false, status = $('#voiceStatus') } = {}) {
  stopVoice();
  const mine = voiceRun;
  status.textContent = 'Getting the voice ready';
  try {
    const clips = await Promise.all(lines.map(async ([text, language]) => (await post('/api/speak', { text, language, slow })).blob()));
    for (const clip of clips) {
      if (mine !== voiceRun) return;
      status.textContent = 'Speaking';
      const src = URL.createObjectURL(clip);
      try {
        player.src = src;
        await new Promise((done, fail) => {
          player.onended = done; player.onpause = () => { if (mine !== voiceRun) done(); };
          player.onerror = () => fail(new Error('This browser could not play the voice. Try Chrome.'));
          player.play().catch(fail);
        });
      } finally { URL.revokeObjectURL(src); }
    }
    if (mine === voiceRun) status.textContent = '';
  } catch (e) {
    if (mine !== voiceRun) return;
    status.textContent = e.name === 'NotAllowedError' ? 'Your browser blocked the sound. Press the button to hear it.' : explain(e);
  }
}

function speakFeedback() {
  const f = take.feedback;
  say([[take.opener, 'mr-IN'], [`${f.strength} ${f.fix}`, 'en-IN'], [RETRY, 'mr-IN']]);
}
$('#hearCoach').onclick = speakFeedback;
$('#hearClearer').onclick = () => say([[take.feedback.clearer, 'en-IN']]);
$('#hearSlow').onclick = () => say([[take.feedback.clearer, 'en-IN']], { slow: true });
$('#again').onclick = () => {
  stopVoice();
  if ($('.steps').hidden) { $('#draw').focus(); return; } // after a sample, there is no topic yet
  resetClock();
  speakStep.scrollIntoView({ block: 'center' });
  $('.rec', speakStep).focus({ preventScroll: true });
};

// ---------- the numbers ----------
function showResult({ transcript, words, seconds, limits }, isSample) {
  const m = analyse(words);
  if (!m) {
    throw new Error(transcript ? 'Sarvam returned the words without timing, so there is nothing to measure. Record again.'
      : 'No speech heard. Move closer to the microphone and record again.');
  }
  take = { transcript, metrics: m, seconds, limits, topic, thought, pointAt: null, at: Date.now() };
  $('#sampleNote').hidden = !isSample;
  $('#tip').textContent = m.tip;
  const pace = m.wpm === null ? 'too short to measure'
    : m.wpm < PACE.slow ? 'on the slow side' : m.wpm > PACE.fast ? 'on the fast side' : 'comfortable to follow';
  const timing = seconds < limits.green ? `short, aim for ${limits.aim}` : seconds <= limits.red + 1 ? 'within time' : 'over time, close sooner';
  const rows = [
    ['Time', clock(seconds), timing],
    ['Fillers', m.fillers, 'um, uh, hmm'],
    ['Long pauses', m.pauses, m.pauses ? `longest ${m.longestPause.toFixed(1)} seconds` : 'none over 0.7 seconds'],
    ['Words a minute', m.wpm ?? '–', pace],
    ['Repeated words', m.repeats, `in ${m.wordCount} words`],
  ];
  $('#numbers').replaceChildren(...rows.map(([name, value, note]) => {
    const div = el('div', ''); const dt = el('dt', name); dt.append(el('small', note));
    div.append(dt, el('dd', value)); return div;
  }));
  const ribbon = [];
  for (const w of m.words) {
    if (w.pauseBefore) {
      const gap = el('span', `${w.pauseBefore.toFixed(1)}s`, 'gap');
      gap.style.width = `${Math.max(2.4, w.pauseBefore * 3)}rem`; // wider = longer silence
      ribbon.push(gap, ' ');
    }
    ribbon.push(w.kind ? el('mark', w.text, w.kind) : w.text, ' ');
  }
  $('#ribbon').replaceChildren(...ribbon);
  $('#result').hidden = false;
  $('#result').focus({ preventScroll: true });
  $('#result').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

// ---------- progress, kept only in this browser: topics and numbers, never your words ----------
const STORE = 'bolbindhaast-practice';
function history() { try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; } }
function remember() {
  if (take.metrics.wpm === null) return;
  const row = { at: take.at, topic: take.topic, seconds: take.seconds, wpm: take.metrics.wpm, point: take.pointAt,
    fillers: take.metrics.fillers / (take.metrics.span / 60) };
  const rows = [...history().filter((r) => r.at !== row.at), row].slice(-50);
  try { localStorage.setItem(STORE, JSON.stringify(rows)); } catch { /* private window: this visit only */ }
  showProgress(rows);
}
function showProgress(rows) {
  $('#progress').hidden = !rows.length;
  if (!rows.length) return;
  const last = rows.at(-1); const before = rows.at(-2);
  $('#trend').textContent = before
    ? (before.fillers.toFixed(1) === last.fillers.toFixed(1) ? `Fillers a minute stayed at ${last.fillers.toFixed(1)} since your previous speech.`
      : `Fillers a minute went from ${before.fillers.toFixed(1)} to ${last.fillers.toFixed(1)} since your previous speech.`)
    : 'This is your starting point. Give another speech to see what changes.';
  $('#progress tbody').replaceChildren(...rows.slice(-8).reverse().map((r) => {
    const tr = el('tr', '');
    tr.append(...[r.topic, clock(r.seconds), r.fillers.toFixed(1), r.wpm, r.point === null ? '–' : `${Math.round(r.point)}s`].map((v) => el('td', v)));
    return tr;
  }));
}
$('#forget').onclick = () => { try { localStorage.removeItem(STORE); } catch { /* nothing stored */ } showProgress([]); };
showProgress(history());

// ---------- the sample ----------
$('#sample').onclick = () => {
  stopCountdown(); stopVoice(); run += 1;
  let t = 0.6;
  const words = [];
  for (const part of 'So um I decided to 0.9 move our launch by one week because uh the the testing was not 1.6 complete and um I felt that like a late launch is better than a broken one'.split(' ')) {
    if (/^\d/.test(part)) { t += Number(part); continue; }
    const len = 0.16 + part.length * 0.035;
    words.push({ text: part, start: t, end: t + len }); t += len + 0.06;
  }
  showResult({ transcript: 'sample', words, seconds: t + 6, limits: LENGTHS.warmup }, true);
  $('#askAgain').hidden = true;
  showCoach({
    mainPointQuote: 'I decided to move our launch by one week',
    reasonQuote: 'because the the testing was not complete',
    finished: true,
    strength: 'You named your decision straight away, so I knew what this was about.',
    fix: 'Pause before your last line. “A late launch is better than a broken one” deserves its own moment.',
    leftOut: '',
    phrases: [{ said: 'I felt that like a late launch', better: 'I believe a late launch' }],
    clearer: 'I decided to move our launch by one week. The testing was not complete. I believe a late launch is better than a broken one.',
  }, OPENERS[0]);
};
