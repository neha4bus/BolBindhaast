// "What got lost": which ideas from your first thought reached your English speech.
// The coach suggests the ideas. This file checks each one against what you really said.
import { findQuote } from './metrics.js';

const list = (t) => String(t || '').toLowerCase().replace(/’/g, "'").split(/\s+/)
  .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '')).filter(Boolean);

export function contains(text, quote) {
  const [all, want] = [list(text), list(quote)];
  return want.length > 0 && all.some((_, i) => want.every((w, j) => all[i + j] === w));
}

// Returns [{ idea, own, state: 'reached' | 'lost' | 'unsure', at, quote }]
export function checkIdeas(ideas, { original, thought, words }) {
  const seen = new Set();
  return (ideas || []).map((i) => {
    const own = contains(original, i.ownWords) ? i.ownWords : '';
    // An idea that cannot be found in your thought was made up, so it is dropped.
    if (!own && !contains(thought, i.thoughtQuote)) return null;
    const key = list(i.idea).join(' ');
    if (!key || seen.has(key)) return null;
    seen.add(key);
    const at = findQuote(words, i.speechQuote);
    // A quote that is not in the speech proves nothing either way, so we say we are not sure.
    const state = at !== null ? 'reached' : i.speechQuote ? 'unsure' : 'lost';
    return { idea: i.idea, own, thoughtQuote: i.thoughtQuote, state, at, quote: at !== null ? i.speechQuote : '' };
  }).filter(Boolean).slice(0, 5);
}

export function ideasLine(ideas, language) {
  const n = (state) => ideas.filter((i) => i.state === state).length;
  const total = ideas.length;
  if (n('reached') === total) return total === 1 ? `Your ${language} idea reached English.` : `All ${total} ideas from your ${language} thought reached English.`;
  const start = `${total} ${total === 1 ? 'idea' : 'ideas'} in ${language}, ${n('reached')} reached English.`;
  return n('unsure') ? `${start} ${n('unsure')} I could not check.` : start;
}

// Draws your ideas on the left, your English on the right, and a line for each one that made it.
export function drawIdeas(host, ideas, language) {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('aria-hidden', 'true');
  const left = el('ol', 'ideas-from'); const right = el('ol', 'ideas-to');
  const notes = { reached: 'reached English', lost: 'lost on the way', unsure: 'could not check' };
  const from = ideas.map((i) => {
    const li = el('li', i.state);
    if (i.own) { li.append(el('strong', '', i.own), el('span', '', i.idea)); } else li.append(el('strong', '', i.idea));
    li.append(el('em', '', notes[i.state])); left.append(li); return li;
  });
  // Right side in the order you said them, so crossing lines show a changed order.
  const to = new Map();
  ideas.map((i, n) => [i, n]).filter(([i]) => i.state === 'reached').sort((a, b) => a[0].at - b[0].at).forEach(([i, n]) => {
    const li = el('li', 'reached'); li.append(el('strong', '', `“${i.quote}”`), el('span', '', `${Math.round(i.at)}s into your speech`)); right.append(li); to.set(n, li);
  });
  if (!to.size) right.append(el('li', 'none', 'None of these reached your English speech yet.'));
  const a = el('div', ''); a.append(el('h3', '', `Your ${language} thought`), left);
  const b = el('div', ''); b.append(el('h3', '', 'Your English speech'), right);
  host.replaceChildren(a, b, svg);

  const draw = () => {
    const box = host.getBoundingClientRect(); if (!box.width) return;
    svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    const gapEnd = right.getBoundingClientRect().left - box.left;
    svg.replaceChildren(...from.flatMap((li, n) => {
      const f = li.getBoundingClientRect(); const x1 = f.right - box.left; const y1 = f.top + f.height / 2 - box.top;
      const path = document.createElementNS(NS, 'path'); path.setAttribute('class', ideas[n].state);
      const dot = document.createElementNS(NS, 'circle'); dot.setAttribute('class', ideas[n].state); dot.setAttribute('r', 5);
      const t = to.get(n)?.getBoundingClientRect();
      const x2 = t ? t.left - box.left : x1 + (gapEnd - x1) * 0.5; const y2 = t ? t.top + t.height / 2 - box.top : y1;
      const mid = (x1 + x2) / 2;
      path.setAttribute('d', `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`);
      dot.setAttribute('cx', x2); dot.setAttribute('cy', y2);
      return [path, dot];
    }));
  };
  draw();
  host.watcher?.disconnect(); host.watcher = new ResizeObserver(draw); host.watcher.observe(host);
}
