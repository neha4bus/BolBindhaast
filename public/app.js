import { analyse, findQuote, PACE } from './metrics.js';
import { compare, fillersPerMinute } from './compare.js';
import { decode, join, split, wav } from './audio.js';
import { checkIdeas, drawIdeas, ideasLine } from './ideas.js';
import { addMyna, setMyna } from './myna.js';
import { drawTimeline, loudness } from './timeline.js';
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
const OFFLINE = 'Could not reach BolBindhaast. Check your connection, then try again.';
const explain = (e) => (e instanceof TypeError ? OFFLINE
  : e.name === 'EncodingError' ? 'That recording was too short. Record it again.' : e.message);

// While the host wakes up or restarts, it can answer with a web page instead of our own reply.
async function readReply(res) {
  const data = await res.json().catch(() => null);
  if (res.ok && data) return data;
  const message = data?.error || 'BolBindhaast is waking up. Wait a few seconds, then try again.';
  throw Object.assign(new Error(message), { shown: message });
}

let topic = '';
let deck = [];
let welcomed = false;
let live = null; // { recorder, button, timer }
let busy = false;
let takes = []; // every take on the current topic, kept only until the topic changes or the page closes
let urls = []; // their recordings
let countdown = null;
let thought = ''; // what you meant, in English, for the current topic
let own = ''; // the same thought in your own words
let ownLanguage = 'Marathi';
let knownIdeas = []; // kept between takes, so both takes are checked against the same ideas
let take = null; // the latest take, with its coaching
let run = 0; // goes up with every take, so late replies for an old one are ignored
const speakStep = $('.speak');
const playback = $('#playback');
const length = () => LENGTHS[$('#length input:checked').value];

// ---------- daily turns ----------
// A judge's link ends in #judge=code. The part after # is never sent in a web address; we pass it on privately.
let judgeCode = '';
try {
  const found = new URLSearchParams(location.hash.slice(1)).get('judge');
  if (found) { sessionStorage.setItem('judge', found); window.history.replaceState(null, '', location.pathname); }
  judgeCode = found || sessionStorage.getItem('judge') || '';
} catch { /* storage blocked: the code lasts until reload */ }
const access = () => (judgeCode ? { 'X-Judge-Code': encodeURIComponent(judgeCode) } : {});
let left = null; // null means no limit
function showLeft(n) {
  left = n;
  $('#left').hidden = n === null;
  $('#left').textContent = n === 0 ? 'No speeches left today. New ones open at midnight, India time.' : `${n} ${n === 1 ? 'speech' : 'speeches'} left today`;
}
fetch('/api/usage', { headers: access() }).then((r) => r.json()).then((u) => showLeft(u.left)).catch(() => {});

addMyna($('#mynaHello')); addMyna($('#mynaCoach'));

// ---------- one screen at a time ----------
const SCREENS = ['start', 'think', 'speak', 'result'];
let screen = 'start';
function go(name) {
  if (screen === 'start' && name !== 'start') window.history.pushState({}, ''); // so the phone's Back button returns to the start
  screen = name;
  for (const s of SCREENS) $(`#${s}`).hidden = s !== name;
  $('#path').hidden = name === 'start';
  for (const li of document.querySelectorAll('#path li')) {
    const at = SCREENS.indexOf(li.dataset.for); const here = SCREENS.indexOf(name);
    li.className = at < here ? 'done' : '';
    if (at === here) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
  (name === 'result' ? $('#result') : $(`#${name} [tabindex="-1"]`)).focus({ preventScroll: true });
}
function home() { stopCountdown(); stopVoice(); run += 1; $('#pick').value = ''; go('start'); }
$('#home').onclick = home;
window.addEventListener('popstate', () => {
  if (live || busy) window.history.pushState({}, ''); // never lose a recording to a stray Back
  else if (screen !== 'start') home();
});

// ---------- the topic ----------
TOPICS.forEach((t) => $('#pick').append(new Option(t, t)));
function draw() {
  if (!deck.length) deck = TOPICS.filter((t) => t !== topic).sort(() => Math.random() - 0.5);
  setTopic(deck.pop());
}
for (const id of ['#draw', '#other', '#fresh']) $(id).onclick = draw;
$('#pick').onchange = (e) => { if (e.target.value) setTopic(e.target.value); };

async function setTopic(text) {
  stopCountdown(); run += 1;
  topic = text; thought = ''; own = ''; knownIdeas = [];
  takes = []; urls.forEach((u) => URL.revokeObjectURL(u)); urls = [];
  playback.hidden = true; playback.removeAttribute('src');
  $('#topic').textContent = text; $('#speakTopic').textContent = text;
  $('.think .out').hidden = true;
  document.querySelectorAll('.step .status').forEach((s) => { s.textContent = ''; });
  document.querySelectorAll('.resend').forEach((b) => { b.hidden = true; });
  resetClock(); go('think');
  const mine = run;
  if ($('#auto').checked) {
    const lines = welcomed ? [[text, 'en-IN']] : [[WELCOME, 'mr-IN'], [text, 'en-IN']];
    welcomed = true;
    await say(lines, { status: $('#topicStatus') });
  }
  if (mine === run && screen === 'think' && !live && !busy) startCountdown();
}

// Thinking time is a nudge. Recording starts only when you press the button.
function startCountdown() {
  let seconds = THINK_SECONDS;
  const show = () => { $('#topicStatus').textContent = seconds > 0 ? `${seconds} seconds to think` : 'Time to speak. Press the button when you are ready.'; };
  show();
  countdown = setInterval(() => { seconds -= 1; show(); if (seconds <= 0) { clearInterval(countdown); countdown = null; } }, 1000);
}
function stopCountdown() {
  if (countdown !== null) { clearInterval(countdown); countdown = null; }
  $('#topicStatus').textContent = '';
}
function speakNow() {
  $('#aim').textContent = `Aim for ${length().aim}. The screen turns green, then yellow, then red.`;
  go('speak'); start(speakStep);
}
$('#ready').onclick = speakNow; $('#ready2').onclick = speakNow;

// ---------- recording ----------
function refreshButtons() {
  for (const b of document.querySelectorAll('.rec')) b.disabled = busy || (live !== null && live.button !== b);
  // The coach stays quiet while you record, so the microphone hears only you.
  for (const id of ['#home', '#ready', '#ready2', '#other', '#fresh', '#hearCoach', '#hearClearer', '#hearSlow', '#again']) $(id).disabled = busy || live !== null;
}
for (const step of document.querySelectorAll('.step')) $('.rec', step).onclick = () => (live ? live.recorder.stop() : start(step));

function resetClock() { $('#clock').textContent = '0:00'; $('#signal').textContent = ''; speakStep.dataset.light = 'none'; }

async function start(step) {
  const isThink = step === $('.think');
  const button = $('.rec', step);
  const status = $('.status', step);
  const limits = length();
  stopCountdown(); stopVoice(); // or the microphone would record the coach
  document.querySelectorAll('audio').forEach((a) => a.pause());
  run += 1; busy = true; refreshButtons();
  $('.resend', step).hidden = true;
  if (!isThink) resetClock();
  status.textContent = 'If your browser asks, allow the microphone.';
  let stream;
  try {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('unsupported');
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    let speech = '';
    if (!isThink) {
      const turn = await readReply(await post('/api/start', {}));
      speech = turn.speech; showLeft(turn.left);
    }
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
      finish(step, new Blob(chunks, { type: recorder.mimeType }), limits, speech);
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
    setMyna('listening');
  } catch (e) {
    stream?.getTracks().forEach((t) => t.stop());
    status.textContent = {
      NotAllowedError: 'The microphone is blocked. Allow it in your browser’s address bar, then try again.',
      NotFoundError: 'No microphone found. Plug one in, then try again.',
      TypeError: OFFLINE,
    }[e.name] || e.shown || 'This browser could not start recording. If you opened this link inside another app, open it in Chrome or Safari instead.';
  } finally { busy = false; refreshButtons(); }
}

async function sendAudio(path, pcm, speech = '') {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'audio/wav', 'X-Speech': speech, ...access() }, body: wav(pcm) });
  return readReply(res);
}

async function finish(step, recording, limits, speech) {
  const status = $('.status', step);
  const isThink = step === $('.think');
  busy = true; refreshButtons();
  $('.resend', step).hidden = true;
  status.textContent = 'Listening back to what you said';
  setMyna('thinking');
  let sent = false;
  let url = '';
  try {
    if (isThink) $('.out', step).hidden = true;
    else {
      url = URL.createObjectURL(recording);
      urls.push(url);
      playback.src = url; playback.hidden = false;
    }
    const pcm = await decode(recording);
    const pieces = split(pcm);
    if (!isThink) { // this copy can be played from any point, which the timeline needs
      url = URL.createObjectURL(wav(pcm)); urls.push(url); playback.src = url;
    }
    sent = true;
    if (isThink) {
      const data = await sendAudio(`/api/think?lang=${$('#lang').value}`, pieces[0].pcm);
      sent = false;
      if (!data.original && !data.english) throw new Error('No speech heard. Move closer to the microphone and record again.');
      $('#original').textContent = data.original;
      $('#original').lang = $('#lang').value;
      $('#translated').textContent = data.english;
      thought = data.english; own = data.original; knownIdeas = [];
      ownLanguage = $('#lang').selectedOptions[0].textContent;
      setMyna('happy');
      $('.out', step).hidden = false;
      $('#ready2').scrollIntoView({ block: 'nearest' });
    } else {
      const said = join(pieces, await Promise.all(pieces.map((p) => sendAudio('/api/english', p.pcm, speech))));
      sent = false;
      showResult({ ...said, seconds: pcm.length / 16000, limits, loud: loudness(pcm), url }, false);
      take.speech = speech;
      if (take.metrics.wpm !== null) takes.push(take);
      showCompare(takes);
      remember();
      askCoach();
    }
    status.textContent = '';
  } catch (e) {
    status.textContent = explain(e); setMyna('resting');
    // A good speech is not lost to a bad connection.
    if (sent) { $('.resend', step).hidden = false; $('.resend', step).onclick = () => finish(step, recording, limits, speech); }
  } finally { busy = false; refreshButtons(); }
}

// ---------- the evaluation ----------
async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...access() }, body: JSON.stringify(body) });
  if (!res.ok) await readReply(res); // throws the reason
  return res;
}

async function askCoach() {
  const mine = run; const asked = take;
  $('#feedback').hidden = true; $('#askAgain').hidden = true;
  $('#opener').textContent = ''; $('#voiceStatus').textContent = ''; $('#hearCoach').hidden = true;
  offerTabs();
  if (asked.metrics.wpm === null) { $('#coachStatus').textContent = 'Speak for at least 10 seconds and I can coach what you said.'; setMyna('resting'); return; }
  $('#coachStatus').textContent = 'Your coach is preparing your evaluation'; setMyna('thinking');
  try {
    const f = await readReply(await post('/api/coach', { topic: asked.topic, transcript: asked.transcript, thought: asked.thought, original: asked.own, knownIdeas, aim: asked.limits.aim, speech: asked.speech }));
    if (mine !== run) return;
    showCoach(f, OPENERS[run % OPENERS.length]);
    showCompare(takes); offerTabs();
    remember();
    if ($('#auto').checked) speakFeedback();
  } catch (e) {
    if (mine !== run) return;
    $('#coachStatus').textContent = explain(e); setMyna('resting');
    $('#askAgain').hidden = false;
    $('#askAgain').onclick = askCoach;
  }
}

function showCoach(f, opener) {
  const { words } = take.metrics;
  take.feedback = f; take.opener = opener;
  setMyna('happy');
  const ideas = take.thought ? checkIdeas(f.ideas, { original: take.own, thought: take.thought, words }) : [];
  if (ideas.length && !knownIdeas.length) knownIdeas = ideas;
  $('#coachStatus').textContent = '';
  $('#opener').textContent = opener;
  $('#strength').textContent = f.strength;
  $('#fix').textContent = f.fix;
  $('#leftOut').textContent = f.leftOut && !ideas.length ? `From your first thought, you left out: ${f.leftOut}` : '';
  $('#clearer').textContent = f.clearer;
  $('.clearer').hidden = !f.clearer;
  const at = findQuote(words, f.mainPointQuote);
  const reason = findQuote(words, f.reasonQuote);
  const late = at !== null && at > take.limits.lateAfter;
  take.pointAt = at;
  // null means the coach's quote was not in the recording, so we cannot tell.
  take.checks = {
    point: at !== null ? at : f.mainPointQuote ? null : 'missing',
    reason: reason !== null ? true : f.reasonQuote ? null : false,
    finished: f.finished,
    ideas: ideas.length && ideas.every((i) => i.state !== 'unsure') ? { reached: ideas.filter((i) => i.state === 'reached').length, total: ideas.length } : null,
  };
  showTimeline();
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
  $('#feedback').hidden = false; $('#hearCoach').hidden = false;
  take.ideasLine = ideas.length ? ideasLine(ideas, take.language) : '';
  $('#lostLine').textContent = take.ideasLine || (take.thought ? 'The coach could not match your ideas this time.'
    : 'Next time, think aloud before you speak. This page will show which of your ideas reached English, and which got lost.');
  if (ideas.length) drawIdeas($('#ideas'), ideas, take.language); else $('#ideas').replaceChildren();
}

function showTimeline() {
  drawTimeline($('#timeline'), { loud: take.loud, seconds: take.seconds, words: take.metrics.words, pointAt: take.pointAt }, { audio: take.url ? playback : null });
  $('#timelineHint').hidden = !take.url;
}

// ---------- the details, one tab at a time ----------
let compareLine = '';
const tabs = [...document.querySelectorAll('[role="tab"]')];
let chosen = false; // once you pick a tab, the app does not move you to another
function openTab(name) {
  for (const t of tabs) {
    const on = t.id === `t-${name}`;
    t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
    $(`#${t.getAttribute('aria-controls')}`).hidden = !on;
  }
}
function offerTabs() {
  const ready = Boolean(take.feedback);
  $('#t-compare').hidden = !compareLine; $('#t-lost').hidden = !ready; $('#t-better').hidden = !ready;
  if (!chosen) openTab(compareLine ? 'compare' : take.ideasLine ? 'lost' : ready ? 'better' : 'voice');
}
tabs.forEach((t) => {
  t.onclick = () => { chosen = true; openTab(t.id.slice(2)); };
  t.onkeydown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!step) return;
    const shown = tabs.filter((x) => !x.hidden); const next = shown[(shown.indexOf(t) + step + shown.length) % shown.length];
    e.preventDefault(); next.click(); next.focus();
  };
});

// ---------- the coach's voice ----------
const player = new Audio();
// Phones only allow sound that starts from a tap, and the coach's voice arrives a moment later.
// Playing a silent clip on the first tap lets this player speak from then on.
document.addEventListener('click', () => {
  player.src = URL.createObjectURL(wav(new Float32Array(800)));
  player.play().catch(() => {});
}, { once: true, capture: true });
let voiceRun = 0;
function stopVoice() {
  voiceRun += 1; player.pause(); setMyna('resting');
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
      status.textContent = 'Speaking'; setMyna('speaking');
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
    if (mine === voiceRun) { status.textContent = ''; setMyna('resting'); }
  } catch (e) {
    if (mine !== voiceRun) return;
    setMyna('resting');
    status.textContent = e.name === 'NotAllowedError' ? `Your browser blocked the sound. ${status.id === 'topicStatus' ? 'Read your topic above.' : 'Press the button to hear it.'}` : explain(e);
  }
}

function speakFeedback() {
  const f = take.feedback;
  const change = compareLine || take.ideasLine ? `${compareLine || take.ideasLine} ` : '';
  say([[take.opener, 'mr-IN'], [`${change}${f.strength} ${f.fix}`, 'en-IN'], [RETRY, 'mr-IN']]);
}
$('#hearCoach').onclick = speakFeedback;
$('#hearClearer').onclick = () => say([[take.feedback.clearer, 'en-IN']]);
$('#hearSlow').onclick = () => say([[take.feedback.clearer, 'en-IN']], { slow: true });
$('#again').onclick = () => { stopVoice(); speakNow(); };
$('#tryit').onclick = home;

// ---------- the numbers ----------
function showResult({ transcript, words, seconds, limits, loud, url = '' }, isSample) {
  const m = analyse(words);
  if (!m) {
    throw new Error(transcript ? 'Sarvam returned the words without timing, so there is nothing to measure. Record again.'
      : 'No speech heard. Move closer to the microphone and record again.');
  }
  take = { transcript, metrics: m, seconds, limits, loud, url, topic, thought, own, language: ownLanguage, checks: null, pointAt: null, at: Date.now() };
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
  $('#ribbon').replaceChildren(...ribbon(m.words));
  $('#again').hidden = isSample; $('#fresh').hidden = isSample; $('#tryit').hidden = !isSample;
  playback.hidden = isSample; compareLine = ''; chosen = false;
  go('result');
  showTimeline();
}

// Your words, with a gold bar for every long silence.
function ribbon(words) {
  const nodes = [];
  for (const w of words) {
    if (w.pauseBefore) {
      const gap = el('span', `${w.pauseBefore.toFixed(1)}s`, 'gap');
      gap.style.width = `${Math.max(2.4, w.pauseBefore * 3)}rem`; // wider = longer silence
      nodes.push(gap, ' ');
    }
    nodes.push(w.kind ? el('mark', w.text, w.kind) : w.text, ' ');
  }
  return nodes;
}

// ---------- before and after: your first take on this topic against your latest ----------
const VERDICTS = { better: '✓ Better', worse: '✗ Slipped', same: 'Same' };
function showCompare(list) {
  $('#compare .pair').replaceChildren(); // also stops an old recording that is playing
  compareLine = '';
  if (list.length < 2) return;
  const first = list[0]; const last = list.at(-1);
  const { rows, headline } = compare(first, last);
  $('#compareTitle').textContent = `Take 1 and take ${list.length}`;
  $('#lastName').textContent = `Take ${list.length}`;
  $('#headline').textContent = headline; compareLine = headline;
  $('#compare tbody').replaceChildren(...rows.map((r) => {
    const tr = el('tr', ''); const name = el('th', r.name); name.scope = 'row';
    tr.append(name, el('td', r.left), el('td', r.right), el('td', VERDICTS[r.verdict] || '–', r.verdict || '')); return tr;
  }));
  const later = []; // charts need to be on the page before they are drawn
  $('#compare .pair').append(...[[first, 1], [last, list.length]].map(([t, n]) => {
    const box = el('div', ''); box.append(el('h3', `Take ${n}`));
    let a = null;
    if (t.url) { a = el('audio', ''); a.controls = true; a.src = t.url; a.setAttribute('aria-label', `Recording of take ${n}`); box.append(a); }
    const chart = el('div', '', 'timeline'); box.append(chart); later.push(() => drawTimeline(chart, { loud: t.loud, seconds: t.seconds, words: t.metrics.words, pointAt: t.pointAt }, { audio: a, scale: Math.max(first.seconds, last.seconds) }));
    const words = el('p', ''); words.append(...ribbon(t.metrics.words)); box.append(words); return box;
  }));
  later.forEach((draw) => draw());
}

// ---------- progress, kept only in this browser: topics and numbers, never your words ----------
const STORE = 'bolbindhaast-practice';
function history() { try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; } }
function remember() {
  if (take.metrics.wpm === null) return;
  const row = { at: take.at, topic: take.topic, seconds: take.seconds, wpm: take.metrics.wpm, point: take.pointAt,
    fillers: fillersPerMinute(take) };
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
// Turns "words 0.9 more words" into timed words, with 0.9 seconds of silence in the middle.
function timed(text) {
  let t = 0.6;
  const words = [];
  for (const part of text.split(' ')) {
    if (/^\d/.test(part)) { t += Number(part); continue; }
    const len = 0.16 + part.length * 0.035;
    words.push({ text: part, start: t, end: t + len }); t += len + 0.06;
  }
  return words;
}
$('#sample').onclick = () => {
  stopCountdown(); stopVoice(); run += 1;
  const limits = LENGTHS.warmup;
  const before = analyse(timed('So um this week we had uh many bugs and 1.4 the the team was tired and um we had meetings and 2.8 uh so then I decided to move our launch by one week and um yeah'));
  // The sample has no recording, so its voice shape is drawn from the words and marked as made up.
  const shape = (words, seconds) => Array.from({ length: 600 }, (_, i) => { const t = (i / 600) * seconds; return words.some((w) => t >= w.start && t <= w.end) ? 0.45 + 0.5 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.31)) : 0.04; });
  const first = { metrics: before, seconds: 17, limits, loud: shape(before.words, 17), pointAt: findQuote(before.words, 'I decided to move our launch'), checks: { point: findQuote(before.words, 'I decided to move our launch'), reason: false, finished: false, ideas: { reached: 2, total: 4 } } };
  const second = timed('I decided to move our launch by one week because the testing was not complete 0.8 We had many bugs and um the team was tired 0.9 One more week gives us time to fix them and I felt that like a late launch is better than a broken one');
  showResult({ transcript: 'sample', words: second, seconds: 21, limits, loud: shape(second, 21) }, true);
  const mine = knownIdeas;
  take.own = 'आपण launch एक आठवडा पुढे ढकलूया. Testing पूर्ण झालं नाही. Team खूप थकली आहे. आणि customers चा विश्वास महत्त्वाचा आहे.';
  take.thought = 'Let us move the launch by one week. Testing is not complete. The team is very tired. And customer trust is important.';
  take.language = 'Marathi';
  $('#askAgain').hidden = true;
  showCoach({
    mainPointQuote: 'I decided to move our launch by one week',
    reasonQuote: 'because the testing was not complete',
    finished: true,
    strength: 'You opened with your decision this time, so I knew what this was about straight away.',
    fix: 'Pause before your last line. “A late launch is better than a broken one” deserves its own moment.',
    leftOut: '',
    ideas: [
      { idea: 'Move the launch by one week', ownWords: 'launch एक आठवडा पुढे ढकलूया', thoughtQuote: 'move the launch', speechQuote: 'move our launch by one week' },
      { idea: 'Testing is not complete', ownWords: 'Testing पूर्ण झालं नाही', thoughtQuote: 'Testing is not complete', speechQuote: 'the testing was not complete' },
      { idea: 'The team is very tired', ownWords: 'Team खूप थकली आहे', thoughtQuote: 'team is very tired', speechQuote: 'the team was tired' },
      { idea: 'Customer trust matters', ownWords: 'customers चा विश्वास महत्त्वाचा आहे', thoughtQuote: 'customer trust is important', speechQuote: '' },
    ],
    phrases: [{ said: 'I felt that like a late launch', better: 'I believe a late launch' }],
    clearer: 'I decided to move our launch by one week. The testing was not complete, and we had many bugs. I believe a late launch is better than a broken one.',
  }, OPENERS[0]);
  knownIdeas = mine; // the sample must not touch your own ideas
  showCompare([first, take]); offerTabs();
};
