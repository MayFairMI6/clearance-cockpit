// Loads the browser files into Node and holds the simulated pilots the tests share.
globalThis.window = globalThis;
require('../web/flight-core.js'); require('../web/traffic.js');
const D = TRAFFIC, START = { ...D.start, cas: 285 }, FT = 30.48;
const fly = (o, seconds) => { for (let i = 0; i < seconds * 60; i++) o.step(1 / 60); return o; };
// one scripted run; `pilot` is called when the assistant alerts, and sets every own call after five seconds
function scripted(timing, pilot, set = 'A') {
  const o = new Core.Aircraft(START), q = new Core.Trial(o, D.sets[set].calls, timing, START), todo = [];
  q.ownCall = D.own; q.onCall = r => { if (r.mine) todo.push([q.t + 5, r.kind, r.value]); }; q.onAlert = r => pilot(q, r, todo);
  for (let i = 0; i < 285 * 60; i++) {
    while (todo[0] && todo[0][0] <= q.t) { const [, k, v] = todo.shift(); o.sel[k] = v; }
    o.step(1 / 60); q.step(1 / 60);
  }
  q.close(); return q.rows;
}
module.exports = { D, START, FT, fly, scripted };
