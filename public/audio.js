// Sarvam's direct API takes up to 30 seconds, so longer speeches are sent in pieces.
export const RATE = 16000;
const WHOLE = 29.5; // short enough to send in one piece
const LATEST = 28; // otherwise cut between 20 and 28 seconds
const EARLIEST = 20;

// Cuts in the quietest third of a second available, so no word is sliced in half.
export function split(pcm, rate = RATE) {
  const pieces = [];
  const size = Math.round(0.3 * rate);
  const hop = Math.round(0.05 * rate);
  let from = 0;
  while (pcm.length - from > WHOLE * rate) {
    let best = from + EARLIEST * rate; let quietest = Infinity;
    for (let at = best; at + size <= from + LATEST * rate; at += hop) {
      let energy = 0;
      for (let i = at; i < at + size; i++) energy += pcm[i] * pcm[i];
      if (energy < quietest) { quietest = energy; best = at; }
    }
    const cut = best + Math.round(size / 2);
    pieces.push({ offset: from / rate, pcm: pcm.subarray(from, cut) });
    from = cut;
  }
  pieces.push({ offset: from / rate, pcm: pcm.subarray(from) });
  return pieces;
}

// Puts the pieces back on one timeline.
export function join(pieces, replies) {
  return {
    transcript: replies.map((r) => r.transcript).filter(Boolean).join(' '),
    words: replies.flatMap((r, i) => r.words.map((w) => ({ ...w, start: w.start + pieces[i].offset, end: w.end + pieces[i].offset }))),
  };
}

export async function decode(blob) {
  const ctx = new AudioContext();
  let sound;
  try { sound = await ctx.decodeAudioData(await blob.arrayBuffer()); } finally { ctx.close(); }
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(sound.duration * RATE)), RATE);
  const src = off.createBufferSource();
  src.buffer = sound; src.connect(off.destination); src.start();
  return (await off.startRendering()).getChannelData(0);
}

export function wav(pcm) {
  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const text = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  text(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  return new Blob([v.buffer], { type: 'audio/wav' });
}
