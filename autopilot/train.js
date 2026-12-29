// Trains a small neural network to fly the aircraft by stick, with an evolution strategy (OpenAI-ES style, black box).
// node train.js [generations]   writes ../web/neural-pilot.js
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads'); const os = require('os'), fs = require('fs'), path = require('path');
globalThis.window = globalThis; require('../web/flight-core.js');
const { Aircraft, wrap, clamp, R } = Core, H = 12, IN = 7, N = IN * H + H + H * 2 + 2;
function rng(s) { return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function sense(o) { return [clamp(wrap(o.sel.heading - o.heading) / 40, -1, 1), o.phi / (30 * R), clamp((o.sel.level - o.fl) / 8, -1, 1), clamp((o.sel.level - o.fl) / 1.2, -1, 1), o.vs / 10, o.gamma / (4 * R), (o.cas - o.sel.speed) / 30]; }
function act(w, x) { let k = 0; const h = new Array(H); for (let j = 0; j < H; j++) { let s = w[IN * H + j]; for (let i = 0; i < IN; i++) s += w[k++] * x[i]; h[j] = Math.tanh(s); } k = IN * H + H; const y = [0, 0]; for (let j = 0; j < 2; j++) { let s = w[N - 2 + j]; for (let i = 0; i < H; i++) s += w[k++] * h[i]; y[j] = Math.tanh(s); } return y; }
// one flight: random start and targets that change; lower cost is better
function fly(w, seed, neural = true, long = false) {
  const r = rng(seed), o = new Aircraft({ x: 0, y: 0, fl: 220 + r() * 150, hdg: r() * 360, cas: 255 + r() * 40 }); o.ap = !neural;
  const pick = () => { o.sel.heading = Math.round(((o.heading + (r() - .5) * 2 * (r() < .3 ? 10 : 120)) + 360) % 360); o.sel.level = clamp(Math.round((o.fl + (r() - .5) * 2 * (r() < .4 ? 3 : 30)) / 1), 200, 385); o.sel.speed = 250 + Math.round(r() * 8) * 5; };
  o.phi = (r() - .5) * 30 * R; o.gamma = (r() - .5) * 3 * R; pick();
  let c = 0, n = 0, px = 0, py = 0, maxBank = 0, overL = 0, settleH = [], settleL = [], side = Math.sign(o.sel.level - o.fl), eH = 0, eL = 0, m = 0; const T = long ? 160 : 110, seg = neural || !long ? T : T;
  for (let k = 0; k < (long ? 3 : 2); k++) { if (k) { pick(); side = Math.sign(o.sel.level - o.fl); }
    for (let i = 0; i < T * 20; i++) { if (neural) { const y = act(w, sense(o)); o.stick.x = y[0]; o.stick.y = y[1]; } else { o.stick.x = o.stick.y = 0; } o.step(.05);
      const dh = Math.abs(wrap(o.sel.heading - o.heading)), dl = Math.abs(o.sel.level - o.fl), bank = Math.abs(o.phi) / R; maxBank = Math.max(maxBank, bank); overL = Math.max(overL, side * (o.fl - o.sel.level));
      if (i % 4 === 0) { const sx = o.stick.x, sy = o.stick.y; c += Math.min(dh, 60) / 30 + Math.min(1, dh / 3) + Math.min(dl, 20) / 8 + Math.min(1, dl / .4) * 1.2 + 3 * Math.max(0, bank - 27) / 5 + 2 * Math.max(0, Math.abs(o.vs) - 11) / 3 + .5 * ((sx - px) ** 2 + (sy - py) ** 2) + .08 * (sx * sx + sy * sy) + (dh < 3 ? bank / 12 : 0) + (dl < 1 ? Math.abs(o.vs) / 4 : 0); px = sx; py = sy; n++; }
      if (i > (T - 20) * 20) { eH += dh; eL += dl; m++; } } }
  return { cost: c / n, maxBank, overL, eH: eH / m, eL: eL / m };
}
module.exports = { fly, act, sense, N, H, IN };
if (!isMainThread) { parentPort.on('message', ({ id, w, seeds }) => { let s = 0; for (const q of seeds) s += fly(w, q).cost; parentPort.postMessage({ id, c: s / seeds.length }); }); }
else if (require.main === module) (async () => {
  const G = +process.argv[2] || 300, P = 64, W = Array.from({ length: Math.min(os.cpus().length, 16) }, () => new Worker(__filename)), r = rng(1), gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185 * r());
  let w = Array.from({ length: N }, () => gauss() * .1), m = w.map(() => 0), v = w.map(() => 0), best = null, bc = 1e9;
  const evalAll = (jobs) => new Promise(done => { const out = new Array(jobs.length); let next = 0, left = jobs.length; for (const k of W) { k.removeAllListeners('message'); const go = () => { if (next < jobs.length) { const id = next++; k.postMessage({ id, ...jobs[id] }); } }; k.on('message', q => { out[q.id] = q.c; if (!--left) done(out); else go(); }); go(); } });
  const val = Array.from({ length: 48 }, (_, i) => 900000 + i);
  for (let g = 1; g <= G; g++) { const sig = .12 * Math.pow(.25, g / G) , lr = .06 * Math.pow(.12, g / G), seeds = Array.from({ length: 6 }, (_, i) => g * 100 + i), E = Array.from({ length: P / 2 }, () => w.map(gauss));
    const c = await evalAll(E.flatMap(e => [{ w: w.map((q, i) => q + sig * e[i]), seeds }, { w: w.map((q, i) => q - sig * e[i]), seeds }])); const order = c.map((q, i) => [q, i]).sort((a, b) => a[0] - b[0]), rank = []; order.forEach(([, i], k) => rank[i] = .5 - k / (P - 1));
    for (let i = 0; i < N; i++) { let q = 0; E.forEach((e, k) => q += (rank[2 * k] - rank[2 * k + 1]) * e[i]); q /= P * sig; q -= .0005 * w[i]; m[i] = .9 * m[i] + .1 * q; v[i] = .999 * v[i] + .001 * q * q; w[i] += lr * (m[i] / (1 - .9 ** g)) / (Math.sqrt(v[i] / (1 - .999 ** g)) + 1e-8); }
    if (g % 20 === 0) { const q = (await evalAll(val.map(s => ({ w, seeds: [s] })))).reduce((a, b) => a + b) / val.length; if (q < bc) { bc = q; best = w.slice(); } if (g % 100 === 0) console.log(g, 'validation cost', q.toFixed(3), 'best', bc.toFixed(3)); } }
  const base = val.reduce((a, s) => a + fly(null, s, false).cost, 0) / val.length; console.log('conventional autopilot, same flights', base.toFixed(3));
  fs.writeFileSync(path.join(__dirname, 'weights.json'), JSON.stringify(best.map(q => +q.toFixed(5)))); W.forEach(k => k.terminate()); process.exit(0);
})();
