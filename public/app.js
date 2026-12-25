import { analyse, findQuote, PACE } from './metrics.js';

const MAX_SECONDS = 29; // Sarvam's direct API accepts up to 30
const $ = (s, el = document) => el.querySelector(s);
const TOPICS = [
  'Explain a decision you made this week.',
  'Tell me about yourself.',
  'What does your job involve? Tell a ten-year-old.',
  'Disagree with something your team believes.',
  'Describe a problem and what you would do first.',
  'What should a visitor to Maharashtra not miss?',
  'Tell the story of something that went wrong.',
];
let topic = 0;
let live = null; // { recorder, stream, timer, button, label }
let busy = false;
let audioUrl = null;
let thought = ''; // what you meant, in English, for the current topic
let take = null; // the latest take, with its coaching
let run = 0; // goes up with every take, so late replies for an old one are ignored

// Fixed, checked lines: the coach's Marathi is never left to a model.
const WELCOME = 'तू बोल बिनधास्त, मी आहे ना!';
const OPENERS = ['छान प्रयत्न!', 'मस्त, ऐकलं मी!', 'बरं, ऐकलं मी!'];
const RETRY = 'चल, पुन्हा एकदा!';
const LATE_SECONDS = 6;

const showTopic = () => { $('#topic').textContent = TOPICS[topic]; };
showTopic();
$('#next').onclick = () => { topic = (topic + 1) % TOPICS.length; showTopic(); thought = ''; $('.think .out').hidden = true; stopVoice(); };
$('#hearTopic').onclick = () => say([[WELCOME, 'mr-IN'], [TOPICS[topic], 'en-IN']], { status: $('#topicStatus') });

function refreshButtons() {
  for (const b of document.querySelectorAll('.rec')) b.disabled = busy || (live !== null && live.button !== b);
  // The coach stays quiet while you record, so the microphone hears only you.
  for (const id of ['#sample', '#hearTopic', '#next', '#hearCoach', '#hearClearer', '#hearSlow']) $(id).disabled = busy || live !== null;
}

for (const step of document.querySelectorAll('.step')) {
  $('.rec', step).onclick = () => (live ? live.recorder.stop() : start(step));
}

async function start(step) {
  const button = $('.rec', step);
  const status = $('.status', step);
  stopVoice(); // or the microphone would record the coach
  run += 1;
  busy = true; refreshButtons();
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
      button.textContent = label;
      button.classList.remove('live');
      live = null;
      finish(step, new Blob(chunks, { type: recorder.mimeType }));
    };
    const tick = () => {
      const left = MAX_SECONDS - (performance.now() - began) / 1000;
      button.textContent = `Stop, ${Math.max(0, Math.ceil(left))}s left`;
      if (left <= 0 && recorder.state === 'recording') recorder.stop();
    };
    recorder.start();
    live = { recorder, button, timer: setInterval(tick, 200) };
    button.classList.add('live');
    tick();
    status.textContent = 'Listening';
  } catch (e) {
    stream?.getTracks().forEach((t) => t.stop());
    status.textContent = {
      NotAllowedError: 'The microphone is blocked. Allow it in your browser’s address bar, then try again.',
      NotFoundError: 'No microphone found. Plug one in, then try again.',
    }[e.name] || 'This browser could not start recording. Try Chrome, at http://localhost.';
  } finally {
    busy = false; refreshButtons();
  }
}

async function finish(step, recording) {
  const status = $('.status', step);
  const isThink = step.dataset.step === 'think';
  busy = true; refreshButtons();
  status.textContent = 'Listening back to what you said';
  try {
    if (!isThink) {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      audioUrl = URL.createObjectURL(recording);
      $('audio', step).src = audioUrl;
      $('audio', step).hidden = false;
      $('#result').hidden = true;
    } else {
      $('.out', step).hidden = true;
    }
    const wav = await toWav(recording);
    const path = isThink ? `/api/think?lang=${$('#lang').value}` : '/api/english';
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    if (isThink) {
      if (!data.original && !data.english) throw new Error('No speech heard. Move closer to the microphone and record again.');
      $('#original').textContent = data.original;
      $('#original').lang = $('#lang').value;
      $('#translated').textContent = data.english;
      thought = data.english;
      $('.out', step).hidden = false;
    } else {
      showResult(data, false);
      askCoach(data.transcript);
    }
    status.textContent = '';
  } catch (e) {
    status.textContent = e instanceof TypeError ? 'Could not reach the app. Is the server still running?'
      : e.name === 'EncodingError' ? 'That recording was too short. Record it again.' : e.message;
  } finally {
    busy = false; refreshButtons();
  }
}

// 16 kHz mono WAV: the same format from every browser, and what Sarvam handles best.
async function toWav(blob) {
  const ctx = new AudioContext();
  let decoded;
  try { decoded = await ctx.decodeAudioData(await blob.arrayBuffer()); } finally { ctx.close(); }
  const rate = 16000;
  const length = Math.min(Math.ceil(decoded.duration * rate), Math.floor(29.9 * rate));
  const off = new OfflineAudioContext(1, Math.max(1, length), rate);
  const src = off.createBufferSource();
  src.buffer = decoded; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const text = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  text(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  pcm.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return new Blob([v.buffer], { type: 'audio/wav' });
}

// ---------- the coach ----------
async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json()).error);
  return res;
}
const explain = (e) => (e instanceof TypeError ? 'Could not reach the app. Is the server still running?' : e.message);

async function askCoach(transcript) {
  const mine = run;
  const { words, wpm } = analyse(take.words);
  $('#feedback').hidden = true; $('#askAgain').hidden = true;
  $('#opener').textContent = ''; $('#voiceStatus').textContent = '';
  if (wpm === null) { $('#coachStatus').textContent = 'Speak for at least 10 seconds and I can coach what you said.'; return; }
  $('#coachStatus').textContent = 'Your coach is thinking about what you said';
  try {
    const f = await (await post('/api/coach', { topic: take.topic, transcript, thought: take.thought })).json();
    if (mine !== run) return;
    showCoach(f, words, OPENERS[run % OPENERS.length]);
    if ($('#auto').checked) speakFeedback();
  } catch (e) {
    if (mine !== run) return;
    $('#coachStatus').textContent = explain(e);
    $('#askAgain').hidden = false;
    $('#askAgain').onclick = () => askCoach(transcript);
  }
}

function showCoach(f, words, opener) {
  take.feedback = f; take.opener = opener;
  $('#coachStatus').textContent = '';
  $('#opener').textContent = opener;
  $('#strength').textContent = f.strength;
  $('#fix').textContent = f.fix;
  $('#leftOut').textContent = f.leftOut ? `From your first thought, you left out: ${f.leftOut}` : '';
  $('#clearer').textContent = f.clearer;
  const at = findQuote(words, f.mainPointQuote);
  const reason = findQuote(words, f.reasonQuote);
  const late = at !== null && at > LATE_SECONDS;
  // A quote we cannot find proves nothing either way, so that check is left out.
  const checks = [
    at === null ? !f.mainPointQuote && [false, 'Main point not clear', 'Say it in your first sentence.']
      : [!late, late ? `Main point after ${Math.round(at)} seconds` : 'Main point came early', `“${f.mainPointQuote}”`],
    reason === null ? !f.reasonQuote && [false, 'No clear reason', 'Add one “because”.'] : [true, 'You gave a reason', `“${f.reasonQuote}”`],
    f.finished ? [true, 'Clear ending', 'You finished the thought.'] : [false, 'It trailed off', 'Decide your last sentence first.'],
  ].filter(Boolean);
  $('#checks').replaceChildren(...checks.map(([ok, title, note]) => {
    const li = document.createElement('li'); li.className = ok ? 'ok' : 'miss';
    const strong = document.createElement('strong'); strong.textContent = `${ok ? '✓' : '✗'} ${title}`;
    const span = document.createElement('span'); span.textContent = note;
    li.append(strong, span); return li;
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
  $('.speak').scrollIntoView({ block: 'center' });
  $('.speak .rec').focus({ preventScroll: true });
};

function showResult({ transcript, words }, isSample) {
  const m = analyse(words);
  if (!m) {
    throw new Error(transcript ? 'Sarvam returned the words without timing, so there is nothing to measure. Record again.'
      : 'No speech heard. Move closer to the microphone and record again.');
  }
  take = { words, topic: TOPICS[topic], thought };
  $('#sampleNote').hidden = !isSample;
  $('#tip').textContent = m.tip;
  const pace = m.wpm === null ? 'too short to measure'
    : m.wpm < PACE.slow ? 'on the slow side' : m.wpm > PACE.fast ? 'on the fast side' : 'comfortable to follow';
  const rows = [
    ['Fillers', m.fillers, 'um, uh, hmm'],
    ['Long pauses', m.pauses, m.pauses ? `longest ${m.longestPause.toFixed(1)} seconds` : 'none over 0.7 seconds'],
    ['Words a minute', m.wpm ?? '–', pace],
    ['Repeated words', m.repeats, `in ${m.wordCount} words`],
  ];
  $('#numbers').replaceChildren(...rows.map(([name, value, note]) => {
    const div = document.createElement('div');
    const dt = document.createElement('dt'); dt.textContent = name;
    const small = document.createElement('small'); small.textContent = note; dt.append(small);
    const dd = document.createElement('dd'); dd.textContent = value;
    div.append(dt, dd); return div;
  }));
  const ribbon = [];
  for (const w of m.words) {
    if (w.pauseBefore) {
      const gap = document.createElement('span');
      gap.className = 'gap';
      gap.style.width = `${Math.max(2.4, w.pauseBefore * 3)}rem`; // wider = longer silence
      gap.textContent = `${w.pauseBefore.toFixed(1)}s`;
      ribbon.push(gap, ' ');
    }
    if (w.kind) {
      const mark = document.createElement('mark');
      mark.className = w.kind; mark.textContent = w.text; ribbon.push(mark, ' ');
    } else ribbon.push(`${w.text} `);
  }
  $('#ribbon').replaceChildren(...ribbon);
  $('#result').hidden = false;
  $('#result').focus({ preventScroll: true });
  $('#result').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

$('#sample').onclick = () => {
  let t = 0.6;
  const words = [];
  for (const part of 'So um I decided to 0.9 move our launch by one week because uh the the testing was not 1.6 complete and um I felt that like a late launch is better than a broken one'.split(' ')) {
    if (/^\d/.test(part)) { t += Number(part); continue; }
    const len = 0.16 + part.length * 0.035;
    words.push({ text: part, start: t, end: t + len }); t += len + 0.06;
  }
  stopVoice(); run += 1;
  showResult({ transcript: 'sample', words }, true);
  $('#askAgain').hidden = true;
  showCoach({
    mainPointQuote: 'I decided to move our launch by one week',
    reasonQuote: 'because the the testing was not complete',
    finished: true,
    strength: 'You named your decision straight away, so I knew what this was about.',
    fix: 'End on your belief: a late launch is better than a broken one. Drop “I felt that like” and just say it.',
    leftOut: '',
    clearer: 'I decided to move our launch by one week. The testing was not complete. A late launch is better than a broken one.',
  }, analyse(words).words, OPENERS[0]);
};
