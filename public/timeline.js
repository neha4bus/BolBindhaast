// Your speech as a picture: voice, silences, fillers, and where your main point came.
const NS = 'http://www.w3.org/2000/svg';
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const make = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };

// Loudness in small slices, from 0 to 1. The recording itself is not kept.
export function loudness(pcm, slices = 600) {
  const out = []; const size = pcm.length / slices;
  for (let s = 0; s < slices; s++) {
    let sum = 0; let n = 0;
    for (let i = Math.floor(s * size); i < Math.floor((s + 1) * size); i++) { sum += pcm[i] * pcm[i]; n++; }
    out.push(n ? Math.sqrt(sum / n) : 0);
  }
  const top = [...out].sort((a, b) => a - b)[Math.floor(slices * 0.97)] || 1e-9;
  return out.map((v) => (top < 1e-4 ? 0 : Math.min(1, v / top)));
}

// data: { loud, seconds, words, pointAt }; scale: seconds across the full width, so two takes can share one ruler.
export function drawTimeline(host, data, { audio = null, scale = data.seconds } = {}) {
  const { loud, seconds, words } = data;
  const first = words[0]?.start || 0;
  const tip = document.createElement('p'); tip.className = 'tl-tip'; tip.hidden = true;
  const pauses = words.map((w, i) => (w.pauseBefore ? { from: words[i - 1].end, to: w.start, s: w.pauseBefore } : null)).filter(Boolean);
  const fillers = words.filter((w) => w.kind === 'filler');
  const point = data.pointAt === null || data.pointAt === undefined ? null : first + data.pointAt;
  let head; let x = () => 0; let width = 0;

  const draw = () => {
    width = host.clientWidth; if (!width) return;
    const H = 150; const mid = 78; const tall = 34; const pad = 8;
    x = (t) => pad + (t / scale) * (width - 2 * pad);
    const svg = make('svg', { viewBox: `0 0 ${width} ${H}`, height: H, role: 'img',
      'aria-label': `Timeline of ${clock(seconds)}: ${pauses.length} long pauses, ${fillers.length} fillers${point === null ? '' : `, main point at ${Math.round(point - first)} seconds`}. The same details are in the transcript.` });
    const step = [5, 10, 15, 30, 60].find((s) => (s / scale) * width > 46) || 60;
    for (let t = 0; t <= seconds + 0.01; t += step) svg.append(make('text', { x: x(t), y: H - 6, class: 'tl-axis', 'text-anchor': t ? 'middle' : 'start' }, clock(t)));
    svg.append(make('line', { x1: x(0), x2: x(seconds), y1: mid, y2: mid, class: 'tl-base' }));
    const inPause = (t) => pauses.some((p) => t > p.from && t < p.to);
    const bars = Math.max(1, Math.floor((x(seconds) - x(0)) / 5));
    for (let b = 0; b < bars; b++) {
      const t = ((b + 0.5) / bars) * seconds; if (inPause(t)) continue;
      const slice = loud.slice(Math.floor((b / bars) * loud.length), Math.max(Math.floor((b / bars) * loud.length) + 1, Math.floor(((b + 1) / bars) * loud.length)));
      const h = Math.max(2, Math.max(...slice) * tall);
      svg.append(make('rect', { x: x(t) - 1.5, y: mid - h, width: 3, height: 2 * h, rx: 1.5, class: 'tl-voice' }));
    }
    for (const p of pauses) {
      const w = Math.max(3, x(p.to) - x(p.from) - 2);
      svg.append(make('rect', { x: x(p.from) + 1, y: mid - 13, width: w, height: 26, rx: 4, class: 'tl-pause' }));
      if (w >= 32) svg.append(make('text', { x: x((p.from + p.to) / 2), y: mid + 5, class: 'tl-in', 'text-anchor': 'middle' }, `${p.s.toFixed(1)}s`));
    }
    let edge = -99;
    for (const f of fillers) {
      const cx = x((f.start + f.end) / 2); const word = f.text.replace(/[^\p{L}\p{M}]/gu, '').toLowerCase();
      svg.append(make('circle', { cx, cy: mid, r: 7, class: 'tl-filler' }));
      const w = word.length * 8 + 6;
      if (cx - w / 2 > edge && cx - w / 2 > 0 && cx + w / 2 < width) { svg.append(make('text', { x: cx, y: mid + tall + 14, class: 'tl-word', 'text-anchor': 'middle' }, word)); edge = cx + w / 2; }
    }
    if (point !== null) {
      const px = x(point); const right = px < width - 100;
      svg.append(make('line', { x1: px, x2: px, y1: 8, y2: mid + tall, class: 'tl-flag' }), make('rect', { x: right ? px : px - 92, y: 6, width: 92, height: 24, rx: 4, class: 'tl-tag' }),
        make('text', { x: right ? px + 46 : px - 46, y: 23, class: 'tl-tagtext', 'text-anchor': 'middle' }, 'Main point'));
    }
    head = make('line', { x1: 0, x2: 0, y1: 34, y2: mid + tall + 4, class: 'tl-head', visibility: 'hidden' });
    svg.append(head);
    host.replaceChildren(svg, tip);
  };

  const timeAt = (e) => Math.min(seconds, Math.max(0, ((e.clientX - host.getBoundingClientRect().left - 8) / (width - 16)) * scale));
  const place = (t) => { head.setAttribute('x1', x(t)); head.setAttribute('x2', x(t)); head.setAttribute('visibility', 'visible'); };
  host.onpointermove = (e) => {
    const t = timeAt(e); place(t);
    const pause = pauses.find((p) => t >= p.from && t <= p.to); const word = words.find((w) => t >= w.start && t <= w.end);
    tip.textContent = `${clock(t)}  ${pause ? `${pause.s.toFixed(1)} seconds of silence` : word ? `“${word.text}”` : ''}`;
    tip.hidden = false; tip.style.left = `${Math.min(Math.max(x(t), 70), width - 70)}px`;
  };
  host.onpointerleave = () => { tip.hidden = true; if (!audio || audio.paused) head?.setAttribute('visibility', 'hidden'); };
  host.classList.toggle('playable', Boolean(audio));
  host.onclick = audio ? (e) => { audio.currentTime = timeAt(e); audio.play().catch(() => {}); } : null;
  if (audio) audio.ontimeupdate = () => { if (!audio.paused && host.isConnected) place(audio.currentTime); };
  draw();
  host.watcher?.disconnect(); host.watcher = new ResizeObserver(() => { if (host.clientWidth !== width) draw(); }); host.watcher.observe(host);
}
