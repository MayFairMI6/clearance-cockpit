const test = require('node:test'), assert = require('node:assert/strict');
const { START } = require('./shared.js'); require('../web/neural-pilot.js');
test('the neural autopilot captures its targets and stays under 30 degrees of bank', () => {
  for (const [level, heading] of [[330, 60], [270, 250], [300, 5]]) {
    const o = new Core.Aircraft(START); o.neural = true; o.sel.level = level; o.sel.heading = heading; let bank = 0;
    for (let i = 0; i < 200 * 60; i++) { o.step(1 / 60); bank = Math.max(bank, Math.abs(o.phi) / Core.R); }
    assert.ok(Math.abs(o.fl - level) < 1 && Math.abs(Core.wrap(o.heading - heading)) < 2 && bank < 30, `${level} ${heading}: ${o.fl} ${o.heading} ${bank}`);
  }
});
