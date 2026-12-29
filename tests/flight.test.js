const test = require('node:test'), assert = require('node:assert/strict');
const { D, START, fly, scripted } = require('./shared.js');

test('the conventional autopilot captures level, heading and speed', () => {
  const o = new Core.Aircraft(START); o.sel = { level: 330, heading: 60, speed: 270 }; fly(o, 200);
  assert.ok(Math.abs(o.fl - 330) < .1 && Math.abs(o.heading - 60) < .5 && Math.abs(o.cas - 270) < 1);
});
test('the Mach 0.80 limit holds at high level', () => {
  const o = new Core.Aircraft(START); o.sel.level = 370; o.sel.speed = 300; fly(o, 400); assert.ok(o.mach < .805);
});
test('every assistant timing appears equally often in each run position', () => {
  const n = {};
  for (let p = 1; p <= 18; p++) for (let r = 1; r <= 3; r++) { const q = Core.plan(p, r); for (const k of [q.condition + r, q.set + r, q.condition + q.set]) n[k] = (n[k] || 0) + 1; }
  assert.ok(Object.values(n).every(v => v === 6), JSON.stringify(n));
});
test('each scripted set has exactly one misheard call, and it moves between sets', () => {
  const at = [...'ABC'].map(s => {
    const wrong = D.sets[s].calls.flatMap((c, i) => c.cs === D.own && c.heard !== c.value ? [i] : []);
    assert.equal(wrong.length, 1); return wrong[0];
  });
  assert.ok(new Set(at).size > 1);
});
test('following a misheard alert scores wrong, rejecting it scores right', () => {
  const misheard = r => r.mine && r.heard !== r.value;
  const followed = scripted('late', (q, r, todo) => todo.push([q.t + 2, r.kind, r.heard])).find(misheard);
  const rejected = scripted('late', q => q.endAlert('rejected')).find(misheard);
  assert.equal(followed.reply, 'followed'); assert.equal(followed.correct, false);
  assert.equal(rejected.reply, 'rejected'); assert.equal(rejected.correct, true);
});
test('a call for another aircraft is right only when nothing is touched', () => {
  assert.ok(scripted('off', () => {}).filter(r => !r.mine).every(r => r.correct));
});
test('"unable" puts the previous clearance back in the record', () => {
  const o = new Core.Aircraft(START), q = new Core.Trial(o, [], 'off', START); q.ownCall = D.own;
  q.hear({ cs: D.own, kind: 'level', value: 310, heard: 310, t: 0 }); assert.equal(q.cleared.level, 310);
  q.unable(); assert.equal(q.cleared.level, START.fl); q.unable(); assert.equal(q.cleared.level, START.fl);
});
