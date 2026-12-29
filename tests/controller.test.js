const test = require('node:test'), assert = require('node:assert/strict');
const { D, START, FT } = require('./shared.js'); require('../web/controller.js');
const LEFT = { A: ['NATOR', 'JIMMI', 'STEPP'], B: ['JIMMI', 'STEPP'], C: ['STEPP'] };
const others = (set, s) => Object.entries(D.sets[set].traffic).map(([cs, a]) => {
  const k = s / D.step, n = Math.min(Math.floor(k), a.p.length - 2), f = k - n, p = a.p[n], q = a.p[n + 1], mix = i => p[i] + (q[i] - p[i]) * f;
  return { cs, x: mix(0), y: mix(1), fl: mix(2), vx: (q[0] - p[0]) / D.step, vy: (q[1] - p[1]) / D.step, vfl: (q[2] - p[2]) / D.step };
});
// seven minutes; pilot(call number, call, controller) says whether the pilot dials the value five seconds later
function run(set, pilot) {
  const o = new Core.Aircraft(START), route = LEFT[set].map(n => ({ x: D.fixes[n][0], y: D.fixes[n][1] }));
  const c = new Controller(D.own, route, 360, { heading: START.hdg, level: START.fl, speed: 285 });
  let todo = [], before = o.cas, closest = 99; const log = [];
  for (let i = 0; i < 420 * 60; i++) {
    const s = i / 60;
    if (i % 60 === 0) {
      const list = others(set, s);
      for (const a of list) if (Math.abs(a.fl - o.fl) < 9.5) closest = Math.min(closest, Math.hypot(a.x - o.x, a.y - o.y) / 1852);
      const r = c.step(s, { x: o.x, y: o.y, fl: o.fl, hdg: o.heading, cas: o.cas, mach: o.mach, v: o.v, vfl: o.vs / FT, acc: o.cas - before }, list, false); before = o.cas;
      if (r) { log.push({ ...r }); if (pilot(log.length, r, c)) todo.push([s + 5, r.kind, r.value]); }
    }
    todo = todo.filter(([at, k, v]) => at > s || (o.sel[k] = v, false)); o.step(1 / 60);
  }
  return { closest, log, o };
}
test('an obedient pilot reaches the requested level and stays 5 nm clear', () => {
  for (const s of 'ABC') { const r = run(s, () => true); assert.ok(r.closest > 5, `${s} ${r.closest}`); assert.ok(Math.abs(r.o.fl - 360) < 1, `${s} ${r.o.fl}`); }
});
test('a pilot who ignores a call is asked, then told again', () => {
  const reasons = run('A', () => false).log.map(r => r.reason); assert.ok(reasons.includes('check')); assert.ok(reasons.includes('repeat'));
});
test('"unable" brings a different clearance', () => {
  const { log } = run('A', (n, r, c) => n > 1 || (c.unable(), false));
  assert.notDeepEqual([log[1].kind, log[1].value], [log[0].kind, log[0].value]);
});
