// मैना, the coach. An original drawing: a common myna perched on a microphone.
const BIRD = `<svg viewBox="0 0 200 190" aria-hidden="true">
<g class="m-mic"><rect x="84" y="146" width="44" height="40" rx="14" fill="#00594f"/><path d="M84 160h44M84 172h44M99 147v38M113 147v38" stroke="#3f8f84" stroke-width="2"/></g>
<path d="M62 108 14 142q-4 8 8 9l56-16z" fill="#3b2720"/><path d="M20 144l26-15 4 9-26 12z" fill="#fff"/>
<path d="M88 134l-3 14M112 134l1 14" stroke="#f6b91a" stroke-width="6" stroke-linecap="round"/><path d="M75 149h20M104 149h20" stroke="#f6b91a" stroke-width="5" stroke-linecap="round"/>
<path d="M58 104c0-34 26-58 54-54 26 4 34 30 26 56-7 22-24 34-46 34-20 0-34-14-34-36z" fill="#7a5340"/><path d="M112 138c16-4 25-16 28-32 4-14 3-26-1-36-10 16-10 46-27 68z" fill="#a67a62"/>
<g class="m-wing"><path d="M60 106c0-20 14-34 32-36 14 10 14 34 2 50-10 10-26 10-34-14z" fill="#4a3127"/><path d="M66 112c8 10 18 10 26 4l-6-10z" fill="#fff"/></g>
<g class="m-head"><path d="M94 60c-4-26 12-44 34-44 24 0 38 18 36 38-2 18-16 28-34 28-20 0-34-8-36-22z" fill="#241a1c"/><path d="M104 22l-14-10 6 16-14-2 14 14z" fill="#241a1c"/>
<path d="M126 36c10-8 26-4 30 8 2 8-6 14-16 12-10-2-18-10-14-20z" fill="#f6b91a"/><circle cx="139" cy="43" r="9" fill="#fff"/><g class="m-eye"><circle cx="141" cy="43" r="5" fill="#241a1c"/><circle cx="143" cy="41" r="1.600" fill="#fff"/></g>
<path class="m-low" d="M154 60q16 4 28 2-10 12-28 8z" fill="#d99a0a"/><path d="M156 46q18 0 32 15-18 5-34 1z" fill="#f6b91a"/></g>
<g class="m-dots" fill="#c2185b"><circle cx="166" cy="20" r="4"/><circle cx="178" cy="14" r="5"/><circle cx="192" cy="8" r="6"/></g></svg>`;

const birds = [];
export function addMyna(host) { host.innerHTML = BIRD; host.classList.add('myna'); host.dataset.mood = 'resting'; birds.push(host); }

let timer;
// Moods: resting, listening, thinking, speaking, happy.
export function setMyna(mood) {
  clearTimeout(timer);
  birds.forEach((b) => { b.dataset.mood = mood; });
  if (mood === 'happy') timer = setTimeout(() => setMyna('resting'), 2400);
}
