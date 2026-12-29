// Writes the trained network for the browser and Unity, and tests it on flights it never saw.
const fs = require('fs'), path = require('path'), P = path.join(__dirname, '..'); const w = JSON.parse(fs.readFileSync(path.join(__dirname, 'weights.json')));
fs.writeFileSync(path.join(P, 'web/neural-pilot.js'), `// AI autopilot: a 7-12-2 neural network (122 numbers) trained by autopilot/train.js. It reads the flight state and moves the stick.
window.NeuralPilot = (() => {
  const W = ${JSON.stringify(w)}, IN = 7, H = 12;
  return { fly(o) {
    const { wrap, clamp, R } = Core, dl = o.sel.level - o.fl, x = [clamp(wrap(o.sel.heading - o.heading) / 40, -1, 1), o.phi / (30 * R), clamp(dl / 8, -1, 1), clamp(dl / 1.2, -1, 1), o.vs / 10, o.gamma / (4 * R), (o.cas - o.sel.speed) / 30], h = [];
    let k = 0; for (let j = 0; j < H; j++) { let s = W[IN * H + j]; for (let i = 0; i < IN; i++) s += W[k++] * x[i]; h.push(Math.tanh(s)); }
    k = IN * H + H; let a = W[W.length - 2], b = W[W.length - 1]; for (let i = 0; i < H; i++) a += W[k++] * h[i]; for (let i = 0; i < H; i++) b += W[k++] * h[i];
    return { x: Math.tanh(a), y: Math.tanh(b) };
  } };
})();
`);
fs.writeFileSync(path.join(P, 'unity/Assets/StreamingAssets/ClearanceCockpit/neural-pilot.json'), JSON.stringify({ w }));
globalThis.window = globalThis; require('../web/flight-core.js'); require('../web/neural-pilot.js'); const { Aircraft, wrap, clamp, R } = Core;
function rng(s) { return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))];
for (const neural of [false, true]) { const M = { eH: [], eL: [], tH: [], tL: [], over: [], bank: [], vs: [], g: [] }; let miss = 0;
  for (let s = 0; s < 300; s++) { const r = rng(5e6 + s), o = new Aircraft({ x: 0, y: 0, fl: 240 + Math.floor(r() * 13) * 10, hdg: Math.floor(r() * 360), cas: 250 + Math.floor(r() * 9) * 5 }); o.neural = neural;
    o.sel.heading = Math.round((o.heading + (r() - .5) * 180 + 360) % 360); o.sel.level = clamp(Math.round(o.fl / 10) * 10 + (Math.floor(r() * 5) - 2) * 10, 200, 390); const side = Math.sign(o.sel.level - o.fl); let tH = 0, tL = 0, ov = 0, bk = 0, vs = 0;
    for (let i = 0; i < 200 * 60; i++) { o.step(1 / 60); const t = i / 60; if (Math.abs(wrap(o.sel.heading - o.heading)) > 1.5) tH = t; if (Math.abs(o.sel.level - o.fl) > .5) tL = t; ov = Math.max(ov, side * (o.fl - o.sel.level)); bk = Math.max(bk, Math.abs(o.phi) / R); vs = Math.max(vs, Math.abs(o.vs) / .00508); }
    const eH = Math.abs(wrap(o.sel.heading - o.heading)), eL = Math.abs(o.sel.level - o.fl) * 100; if (eH > 3 || eL > 100) miss++; M.eH.push(eH); M.eL.push(eL); M.tH.push(tH); M.tL.push(tL); M.over.push(ov * 100); M.bank.push(bk); M.vs.push(vs); }
  console.log(neural ? 'neural      ' : 'conventional', 'missed', miss, '/300', Object.entries({ 'heading error deg': M.eH, 'level error ft': M.eL, 'time to heading s': M.tH, 'time to level s': M.tL, 'overshoot ft': M.over, 'bank deg': M.bank, 'climb ft/min': M.vs }).map(([k, a]) => `${k} median ${q(a, .5).toFixed(1)} worst ${q(a, 1).toFixed(1)}`).join(' | ')); }
