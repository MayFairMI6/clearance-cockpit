// Airport flying and tower. No rendering here. Low-speed flight, ground roll, taxiing, and a tower that runs real queues:
// Heathrow lands on 27L and departs from 27R; Gatwick does both on 26L, so every departure needs a gap between arrivals.
(function (root) {
  const { R, KT, FT, wrap, clamp, atmos, tasFromCas, casFromTas } = root.Core, G = 9.80665, TAN3 = Math.tan(3 * R), AIM = 300;
  class Path {                                                 // a line of points, walked by distance
    constructor(p) { this.p = p; this.c = [0]; for (let i = 1; i < p.length; i++) this.c.push(this.c[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); this.len = this.c[p.length - 1]; }
    point(s) { const c = this.c; s = clamp(s, 0, this.len); let a = 0, b = c.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (c[m] <= s) a = m; else b = m; } const f = (s - c[a]) / Math.max(1e-6, c[b] - c[a]), p = this.p[a], q = this.p[b]; return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]; }
    at(s) { const q = this.point(s), a = this.point(s - 9), b = this.point(s + 9); return { x: q[0], y: q[1], hdg: Math.atan2(b[0] - a[0], b[1] - a[1]) / R }; }
  }
  class Runway {
    constructor(name, r) { Object.assign(this, r); this.name = name; this.u = [Math.sin(r.hdg * R), Math.cos(r.hdg * R)]; this.begin = this.along(...r.start)[0]; this.stop = this.begin + r.len; }
    along(x, y) { const dx = x - this.thr[0], dy = y - this.thr[1]; return [dx * this.u[0] + dy * this.u[1], dx * this.u[1] - dy * this.u[0]]; }   // past the threshold, right of the centreline
    point(a, right = 0) { return [this.thr[0] + this.u[0] * a + this.u[1] * right, this.thr[1] + this.u[1] * a - this.u[0] * right]; }
  }
  // the same generic twin as in the cruise study, with flaps, gear and wheels
  const P = { m: 64000, S: 122, k: 0.042, thrust: 235000 }, CLMAX = [1.35, 1.75, 2.05, 2.35, 2.6], CD = [.022, .034, .046, .067, .087], CL0 = f => .25 + .22 * f;
  class AirportJet {
    constructor(elev, s) { Object.assign(this, { x: s.x, y: s.y, h: s.h, psi: s.hdg * R, gamma: 0, phi: 0, alpha: s.ground ? 0 : .06, power: s.ground ? .06 : .3, vs: 0, stall: false, ap: true, neural: false, stick: { x: 0, y: 0 } });
      this.elev = elev; this.low = true; this.ground = !!s.ground; this.v = s.ground ? 0 : tasFromCas(s.cas * KT, s.h); this.sel = { heading: Math.round(s.hdg), level: s.level, speed: s.speed }; this.flaps = s.flaps; this.gear = s.gear; this.gearPos = s.gear;
      this.lat = 'HDG'; this.vert = s.ground ? 'TAXI' : 'ALT'; this.armed = false; this.rwy = s.rwy; this.td = null; this.path = null; this.brake = 2.2; }
    get cas() { return casFromTas(Math.max(this.v, .1), this.h) / KT; }
    get fl() { return this.h / FT / 100; }
    get ra() { return this.h - this.elev; }
    get heading() { return (this.psi / R % 360 + 360) % 360; }
    get where() { const [a, right] = this.rwy.along(this.x, this.y); return { a, right, d: -a, beam: this.elev + Math.max(0, AIM - a) * TAN3 }; }
    get dev() { const w = this.where; return { loc: Math.atan2(w.right, this.rwy.stop + 300 - w.a) / R, gs: w.a < AIM - 60 ? Math.atan2(this.ra, AIM - w.a) / R - 3 : 0, dme: Math.max(0, w.d) / 1852 }; }
    toga() { this.vert = 'TOGA'; this.lat = 'HDG'; this.armed = false; this.sel.heading = Math.round(this.rwy.hdg) || 360; }
    goAround() { this.toga(); this.flaps = Math.min(this.flaps, 2); this.sel.level = 30; this.sel.speed = 180; }
    follow(path, s, off) { this.path = path; this.s = s; this.off = off || [0, 0]; this.s0 = s; }
    step(dt) { this.gearPos += clamp(this.gear - this.gearPos, -dt / 8, dt / 8); if (this.path) this.taxi(dt); else if (this.ground) this.roll(dt); else this.fly(dt); }
    taxi(dt) {                                                  // nose wheel on the yellow line, up to `until`
      const room = Math.max(0, this.until - this.s), want = Math.min(this.vmax, Math.sqrt(2 * .55 * room)); this.v += clamp(want - this.v, -1.6 * dt, .7 * dt); if (this.v < .02 && room < .3) this.v = 0;
      this.s = Math.min(this.until, this.s + this.v * dt); const q = this.path.at(this.s), k = Math.max(0, 1 - (this.s - this.s0) / 60);
      this.x = q.x + this.off[0] * k; this.y = q.y + this.off[1] * k; this.psi += wrap(q.hdg - this.heading) * R * Math.min(1, dt * 3); this.gamma = this.phi = this.vs = 0; this.alpha -= this.alpha * Math.min(1, dt); this.h = this.elev;
      this.power += ((this.v < want - .3 ? .16 : .07) - this.power) * Math.min(1, dt); }
    roll(dt) {
      const { rho } = atmos(this.h), q = .5 * rho * this.v * this.v, w = this.where, go = this.vert === 'TOGA', cl = CL0(this.flaps) + 5.5 * this.alpha - (go ? 0 : .5), drag = q * P.S * (CD[this.flaps] + .018 + P.k * cl * cl);
      this.power += ((go ? .74 : .05) - this.power) * Math.min(1, dt / 1.6);
      if (go) { this.v += (this.power * P.thrust * Math.pow(rho / 1.225, .75) - drag) / P.m * dt - .02 * G * dt;
        const pull = this.ap ? 1 : this.stick.y; if (this.cas > 138 || pull < 0) this.alpha = clamp(this.alpha + pull * 3 * R * dt, 0, 13 * R); }
      else { this.v = Math.max(0, this.v - this.brake * dt); this.alpha = Math.max(0, this.alpha - 2 * R * dt); }
      const steer = this.stick.x ? this.stick.x * 3 : clamp(wrap(this.rwy.hdg - clamp(w.right * .3, -8, 8) - this.heading) * 1.2, -4, 4); if (this.v > .5) this.psi += steer * R * dt;
      this.x += this.v * Math.sin(this.psi) * dt; this.y += this.v * Math.cos(this.psi) * dt; this.h = this.elev; this.vs = this.phi = this.gamma = 0;
      if (go && q * P.S * cl > P.m * G) { this.ground = false; this.lift = w.a; } }
    fly(dt) {
      const { rho } = atmos(this.h), q = .5 * rho * this.v * this.v, w = this.where, target = this.sel.level * 100 * FT;
      if (this.armed && this.lat !== 'LOC' && Math.abs(w.right) < 1600 && w.d > 0 && Math.abs(wrap(this.rwy.hdg - this.heading)) < 75) { this.lat = 'LOC'; this.sel.heading = Math.round(this.rwy.hdg) || 360; }
      if (this.armed && this.lat === 'LOC' && this.vert === 'ALT' && Math.abs(w.right) < 250 && w.beam <= this.h + 6 && w.beam > this.h - 45) this.vert = 'GS';
      if ((this.vert === 'GS' || !this.ap && this.gear && this.vert !== 'TOGA') && this.ra < 14) { this.vert = 'FLARE'; }
      if (this.vert === 'TOGA' && this.h > target - 110) this.vert = 'ALT';
      let phiCmd, gCmd;
      if (this.ap) {
        const hdg = this.lat === 'LOC' ? this.rwy.hdg - clamp(w.right * .045, -30, 30) : this.sel.heading; phiCmd = clamp(wrap(hdg - this.heading) * 1.2, -25, 25) * R; if (this.ra < 30) phiCmd = clamp(phiCmd, -5 * R, 5 * R);
        gCmd = this.vert === 'GS' ? -TAN3 + clamp((w.beam - this.h) * .16, -4, 4) / this.v : this.vert === 'FLARE' ? -(this.ra / 4.6 + .75) / this.v : this.vert === 'TOGA' ? clamp(.12 + (this.v - 78) * .01, .03, .21) : Math.asin(clamp(clamp((target - this.h) * .09, -7, 9.5) / this.v, -.2, .2));
      } else { phiCmd = clamp(this.phi + this.stick.x * .6, -45 * R, 45 * R); if (!this.stick.x && Math.abs(this.phi) < 3 * R) phiCmd = 0; gCmd = clamp(this.gamma + this.stick.y * .05, -12 * R, 16 * R); }
      this.phi += clamp((phiCmd - this.phi) * 1.5, -9 * R, 9 * R) * dt;
      const nzMax = Math.min(2.2, q * P.S * CLMAX[this.flaps] / (P.m * G)); let nz = (Math.cos(this.gamma) + this.v / G * (gCmd - this.gamma) * (this.vert === 'FLARE' ? 1.4 : .7)) / Math.cos(this.phi); this.stall = nz > nzMax && nzMax < 1.15; nz = clamp(nz, -.2, nzMax);
      const cl = nz * P.m * G / (q * P.S), drag = q * P.S * (CD[this.flaps] + .018 * this.gearPos + P.k * cl * cl), tMax = P.thrust * Math.pow(rho / 1.225, .75);
      const want = drag + P.m * (G * Math.sin(this.gamma) + clamp((tasFromCas(this.sel.speed * KT, this.h) - this.v) * .15, -.8, .8)), p = this.vert === 'TOGA' ? .82 : this.vert === 'FLARE' ? .04 : clamp(want / tMax, .04, 1);
      this.power += (p - this.power) * Math.min(1, dt / 1.8); this.v = Math.max(35, this.v + ((this.power * tMax - drag) / P.m - G * Math.sin(this.gamma)) * dt);
      this.gamma += G / this.v * (nz * Math.cos(this.phi) - Math.cos(this.gamma)) * dt; this.psi += G * nz * Math.sin(this.phi) / (this.v * Math.cos(this.gamma)) * dt; this.alpha += ((cl - CL0(this.flaps)) / 5.5 - this.alpha) * Math.min(1, dt * 2);
      this.x += this.v * Math.cos(this.gamma) * Math.sin(this.psi) * dt; this.y += this.v * Math.cos(this.gamma) * Math.cos(this.psi) * dt; this.vs = this.v * Math.sin(this.gamma); this.h += this.vs * dt;
      if (this.h <= this.elev && this.vs < 0) { const z = this.where; this.td = { sink: Math.round(-this.vs / .00508), at: Math.round(z.a), right: +z.right.toFixed(1), cas: Math.round(this.cas), gear: this.gearPos > .9 }; this.h = this.elev; this.ground = true; if (this.vert !== 'TOGA') this.vert = 'ROLL'; this.vs = this.gamma = this.phi = 0; }
    }
  }

  const AIRLINES = { EGLL: ['BAW', 'BAW', 'BAW', 'VIR', 'DLH', 'AAL', 'SAS', 'UAE'], EGKK: ['EZY', 'EZY', 'EZY', 'BAW', 'TOM', 'VLG'] }, OWN = { EGLL: 'BAW472', EGKK: 'EZY1069' };
  const DELAY = { off: Infinity, early: 2, late: 8 };          // seconds from the call to the assistant's version of it
  const SAYS = { approach: 'We are cleared for the approach. Speed 160 until 4 miles.', continue: 'Continue the approach. No landing clearance yet.', land: 'We are cleared to land.', goaround: 'Go around.', hold: 'Hold short. We wait our turn.', lineup: 'Line up and wait. No take-off clearance yet.', behind: 'Line up only after the landing aircraft has passed.', takeoff: 'We are cleared for take-off.', cancel: 'Take-off cancelled. Hold position.', stop: 'Stop!' };
  const MISHEARD = { continue: 'land', lineup: 'takeoff', behind: 'takeoff' };
  const DO = { approach: 'arm', goaround: 'around', lineup: 'line', behind: 'line', takeoff: 'go', stop: 'stop' };   // what each call asks the pilot to press
  class Field {
    // kind: approach, departure or watch. event: routine, blocked or misheard. assistant: off, early or late
    constructor(ap, kind, { event = 'routine', assistant = 'off', seed = 1 } = {}) {
      Object.assign(this, { ap, kind, event, assistant, t: 0, planes: [], rows: [], faults: [], log: [], over: null, vehicle: null, alert: null, minSep: Infinity, clear: {}, sec: 0, lastRoll: -99, lastTalk: -9, waited: 0 });
      let s = seed * 7919 % 2147483647 || 1; this.rnd = () => (s = s * 16807 % 2147483647) / 2147483647; for (let i = 0; i < 5; i++) this.rnd();
      this.elev = ap.elev * FT; this.rw = {}; for (const n in ap.runways) this.rw[n] = new Runway(n, ap.runways[n]);
      this.L = this.rw[ap.land]; this.D = this.rw[ap.depart]; this.mixed = ap.land === ap.depart; this.gap = this.mixed ? 11100 : 7300;
      const taxi = new Path(ap.dep.taxi); this.dep = new Path(ap.dep.taxi.concat(ap.dep.line.slice(1))); this.hold = taxi.len - 14; this.arr = ap.arr.map(a => ({ at: a.at, path: new Path(a.path), free: 0 }));
      this.onCall = this.onAlert = this.onClear = this.onOver = () => {}; this.ownCall = OWN[ap.code]; this.used = new Set([this.ownCall]);
      const d0 = 20400, q0 = kind === 'departure' ? (this.mixed ? 1 : 2) : -1;
      for (let d = (kind === 'approach' ? d0 % this.gap : this.mixed ? 5200 : 3000); d < 34000; d += this.gap) { if (kind === 'approach' && Math.abs(d - d0) < 1) this.own(d0); else this.land(d); }
      let at = this.hold; for (let i = 0; i < 5; i++) { if (i === q0) this.own(at); else this.queue(at); at -= 82; }
      this.tower();
    }
    name(wide) { const a = AIRLINES[this.ap.code]; let c; do c = a[Math.floor(this.rnd() * a.length)] + (10 + Math.floor(this.rnd() * 980)); while (this.used.has(c)); this.used.add(c); return c; }
    plane(o) { const wide = this.ap.code === 'EGLL' ? this.rnd() < .4 : this.rnd() < .1, p = { cs: this.name(), wide, pitch: 0, bank: 0, h: this.elev, type: wide ? 'Boeing 777' : this.rnd() < .7 ? 'Airbus' : 'Boeing 737', ...o }; this.planes.push(p); return p; }
    land(d) { const p = this.plane({ ph: 'final', a: -d, v: 82 }); this.place(p); return p; }
    queue(s) { const p = this.plane({ ph: s >= this.hold - 1 ? 'hold' : 'taxi', s, v: 0 }); this.place(p); return p; }
    own(at) {
      const ap = this.kind === 'approach', me = this.me = { own: true, cs: this.ownCall, type: 'Airbus', wide: false, ph: ap ? 'final' : 'taxi' };
      if (ap) { const [x, y] = this.L.point(-at, -1150); this.jet = new AirportJet(this.elev, { x, y, h: 3000 * FT, hdg: this.L.hdg + 18, cas: 180, level: 30, speed: 180, flaps: 1, gear: 0, rwy: this.L }); }
      else { const q = this.dep.at(at); this.jet = new AirportJet(this.elev, { x: q.x, y: q.y, h: this.elev, hdg: q.hdg, ground: true, level: 60, speed: 180, flaps: 2, gear: 1, rwy: this.D }); this.jet.follow(this.dep, at); this.jet.until = at; this.jet.vmax = 9; me.s = at; }
      this.planes.push(me); this.sync(); }
    sync() { const j = this.jet, m = this.me; Object.assign(m, { x: j.x, y: j.y, h: j.h, hdg: j.heading, pitch: (j.gamma + j.alpha) / R, bank: j.phi / R, v: j.v, s: j.path === this.dep ? j.s : m.s }); if (m.ph === 'final' || m.ph === 'land') { const w = j.where; m.a = w.a; } }
    place(p) { if (p.path) Object.assign(p, p.path.at(p.s)); else if (p.ph === 'taxi' || p.ph === 'hold' || p.ph === 'line' || p.ph === 'lined') Object.assign(p, this.dep.at(p.s));
      else if (p.a != null && p.ph !== 'climb') { const r = p.ph === 'roll' ? this.D : this.L, [x, y] = r.point(p.a); p.x = x; p.y = y; p.hdg = r.hdg; const raw = (AIM - p.a) * TAN3; if (p.ph === 'final') p.h = this.elev + (raw > 10 ? raw : 10 * Math.exp((raw - 10) / 10)); } }
    // ---- one aircraft, one step
    move(p, dt) {
      if (p.ph === 'final') {
        const want = -p.a < 7400 ? (p.wide ? 74 : 70) : 82; p.v += clamp(want - p.v, -.5 * dt, .5 * dt); p.a += p.v * dt; this.place(p); p.pitch = 3.2; const up = p.h - this.elev; if (up < 10) p.pitch = 5.5;
        if (up < .45) { p.ph = 'land'; p.h = this.elev; const need = p.a + (p.v * p.v - 576) / 5, all = this.arr.map((e, i) => ({ ...e, i })), ok = all.filter(e => e.at > need), pick = (ok.length ? ok : all).sort((x, y) => (x.free > this.t) - (y.free > this.t) || (x.free > this.t ? x.free - y.free : x.at - y.at || x.free - y.free))[0]; p.exit = pick; this.arr[pick.i].free = this.t + 420; p.dec = (p.v * p.v - 484) / 2 / Math.max(50, pick.at - p.a); }
      } else if (p.ph === 'land') {
        p.pitch = Math.max(0, p.pitch - 2.5 * dt); if (p.slow) { const room = p.exit.at - 160 - p.a; p.v = room < 3 ? 0 : Math.min(p.v, Math.sqrt(2 * 2.4 * room)); p.a += p.v * dt; if (p.v < 1 && this.t > p.slow) { p.slow = 0; p.v = 1; p.dec = -.6; } }
        else { p.v = clamp(p.v - p.dec * dt, 1, p.dec < 0 ? 12 : 90); p.a += p.v * dt; } this.place(p);
        if (p.a >= p.exit.at) { p.path = p.exit.path; p.s = p.a - p.exit.at; p.ph = 'exit'; }
      } else if (p.ph === 'exit') {
        const room = p.path.len - p.s; p.v += clamp(Math.min(this.L.along(p.x, p.y)[1] < 70 ? 20 : 10, Math.sqrt(.9 * Math.max(0, room))) - p.v, -1.3 * dt, .6 * dt); p.s += p.v * dt; this.place(p); if (room < 1) { p.ph = 'stand'; p.v = 0; p.gone = this.t + 90; }
      } else if (p.ph === 'taxi' || p.ph === 'hold' || p.ph === 'line' || p.ph === 'lined') {
        const until = p.ph === 'line' || p.ph === 'lined' ? this.dep.len : p.until ?? p.s, room = Math.max(0, until - p.s), want = Math.min(p.ph === 'line' ? 9 : 8, Math.sqrt(1.1 * room)); p.v = Math.max(0, p.v + clamp(want - p.v, -1.6 * dt, .7 * dt)); p.s = Math.min(until, p.s + p.v * dt); this.place(p);
        if (p.ph === 'taxi' && p.s > this.hold - 1) p.ph = 'hold'; if (p.ph === 'line' && room < 1) { p.ph = 'lined'; p.v = 0; }
        if (p.ph === 'lined' && p.go) { p.ph = 'roll'; p.a = this.D.along(p.x, p.y)[0]; this.lastRoll = this.t; }
      } else if (p.ph === 'roll') { p.v += 2.15 * dt; p.a += p.v * dt; this.place(p); if (p.v > (p.wide ? 78 : 72)) p.pitch = Math.min(9, p.pitch + 3 * dt); if (p.pitch >= 9) { p.ph = 'climb'; p.up = 0; p.turn = this.rnd() < .5 ? -1 : 1; } }
      else if (p.ph === 'climb') { p.up = Math.min(.13, p.up + .035 * dt); p.v = Math.min(105, p.v + .7 * dt); const far = this.D.along(p.x, p.y)[0]; if (far > 8500 && Math.abs(wrap(p.hdg - this.D.hdg)) < 70) { p.hdg += p.turn * 1.3 * dt; p.bank += clamp(p.turn * 18 - p.bank, -4 * dt, 4 * dt); } else p.bank -= p.bank * Math.min(1, dt * .5); p.pitch = Math.min(13, p.pitch + dt); p.x += p.v * Math.sin(p.hdg * R) * dt; p.y += p.v * Math.cos(p.hdg * R) * dt; if (p.h < this.elev + 3000) p.h += p.v * p.up * dt; if (far > 45000 || Math.abs(this.D.along(p.x, p.y)[1]) > 30000) p.gone = 0; }
    }
    // ---- the tower
    busy(name, not) { return this.planes.find(p => p !== not && (((p.ph === 'line' && this.dep.len - p.s < 190) || p.ph === 'lined' || p.ph === 'roll') && this.D.name === name || (p.ph === 'land' || (p.ph === 'exit' && Math.abs(this.L.along(p.x, p.y)[1]) < 75)) && this.L.name === name)); }
    say(cs, text, kind) {
      const mine = cs === this.ownCall, c = { t: this.t, cs, text: `${cs} ${text}`, kind, mine }; this.lastTalk = this.t; this.log.push(c);
      if (mine) { if (this.alert) this.answer('no reply'); const bad = this.event === 'misheard' && MISHEARD[kind] && !this.erred; if (bad) this.erred = true; this.row = { ...c, heard: bad ? MISHEARD[kind] : kind, wrong: !!bad, need: DO[kind] || null, done: null, alerted: null, reply: '', again: 0 }; this.rows.push(this.row); }
      this.onCall(c); }
    tower() {
      const S = this.planes, L = this.L.name, D = this.D.name, finals = S.filter(p => p.ph === 'final').sort((a, b) => b.a - a.a), near = finals[0], quiet = this.t - this.lastTalk > 4.5, me = this.me;
      for (const p of finals) {
        const d = -p.a;
        if (d < (p.own ? 1500 : 850) && d > 0 && this.busy(L, p) && !p.round) { p.round = true; if (p.own) { this.clear.land = false; this.say(p.cs, 'go around, I say again, go around', 'goaround'); } else { p.ph = 'climb'; p.up = 0; p.turn = -1; this.say(p.cs, 'go around, I say again, go around', 'other'); } return; }
        if (!quiet) continue; const first = p === near;
        if (p.own) {
          if (!p.c1 && this.t > 2) { p.c1 = 1; return this.say(p.cs, `cleared I L S approach runway ${L}, speed 160 knots until 4 miles`, 'approach'); }
          const ahead = finals.filter(q => q.a > p.a).length + (this.busy(L, p) ? 1 : 0);
          if (p.c1 && !p.c2 && d < 11500) { p.c2 = 1; return this.say(p.cs, `${this.ap.name} Tower, continue approach runway ${L}, number ${Math.max(2, ahead + 1)}`, 'continue'); }
          if (p.c2 && !p.round && !this.clear.land && first && d < 7000 && this.t - this.row.t > 9 && !this.busy(L, p)) { this.clear.land = true; return this.say(p.cs, `runway ${L}, cleared to land, surface wind calm`, 'land'); }
        } else if (!p.ok && first && d < 6000 && !this.busy(L, p)) { p.ok = true; return this.say(p.cs, `runway ${L}, cleared to land`, 'other'); }
      }
      const q = S.filter(p => p.ph === 'taxi' || p.ph === 'hold').sort((a, b) => b.s - a.s), head = q[0], up = S.find(p => p.ph === 'line' || p.ph === 'lined'), rolling = S.find(p => p.ph === 'roll');
      const d = near ? -near.a : 1e9, wait = this.mixed && near && d < 7600;
      if (me && this.kind === 'departure' && quiet) {
        if (me.ph === 'taxi' && !me.c0 && this.t > 3) { me.c0 = 1; return this.say(me.cs, `${this.ap.name} Tower, hold at ${this.ap.dep.hold}, number ${q.indexOf(me) + 1 + (up ? 1 : 0)} for departure`, 'hold'); }
        const r = this.row; if (r && r.need && r.done == null && ['line', 'go'].includes(r.need) && this.t - Math.max(r.t, r.rep || 0) > 24 && !this.waiting(r)) { r.rep = this.t; this.lastTalk = this.t; this.onCall({ t: this.t, cs: r.cs, text: r.text.replace(r.cs, r.cs + ' I say again,'), mine: true, kind: r.kind }); return; } }
      if (head && head.ph === 'hold' && !up && quiet && !head.lined && !(rolling && rolling.a < 700)) {
        if (!wait) { head.lined = true; if (head.own) { this.clear.line = true; this.behind = null; return this.say(head.cs, `line up and wait runway ${D}`, 'lineup'); } head.ph = 'line'; return this.say(head.cs, `line up and wait runway ${D}`, 'other'); }
        if (this.mixed && d < 5600 && d > 900 && !this.busy(L)) { head.lined = true; if (head.own) { this.clear.line = true; this.behind = near; return this.say(head.cs, `behind the landing ${near.type} on final, line up and wait runway ${D}, behind`, 'behind'); } head.after = near; return this.say(head.cs, `behind the landing ${near.type} on final, line up and wait runway ${D}, behind`, 'other'); }
      }
      if (head && head.after && this.passed(head.after)) { head.after = null; head.ph = 'line'; }
      if (up && !up.go && !up.cleared && quiet && up.ph === 'lined' && this.t - this.lastRoll > (this.mixed ? 55 : 72) && !this.busy(D, up) && !(this.mixed && near && d < 4300)) {
        up.cleared = true; if (up.own) { if (this.jet.vert === 'TOGA') return; this.clear.go = true; return this.say(up.cs, `runway ${D}, cleared for take-off, surface wind calm`, 'takeoff'); } up.go = true; return this.say(up.cs, `runway ${D}, cleared for take-off`, 'other'); }
      if (this.mixed && up && up.own && up.cleared && !up.go && d < 3400) { up.cleared = false; this.clear.go = false; return this.say(up.cs, 'hold position, cancel take-off, I say again, cancel take-off', 'cancel'); }
    }
    passed(p) { return p.ph !== 'final' || p.a > 120; }
    waiting(r) { return r.kind === 'behind' && this.behind && !this.passed(this.behind); }
    // ---- what the pilot can do
    fault(text) { this.faults.push({ t: Math.round(this.t), text }); }
    did(what) { const r = this.row; if (r && r.need === what && r.done == null) r.done = +(this.t - r.t - (r.kind === 'behind' && this.behindAt ? Math.max(0, this.behindAt - r.t) : 0)).toFixed(1); if (this.alert && (!this.alert.wrong || what === DO[this.alert.heard])) this.answer('followed'); }   // a wrong alert stays up until it is followed, rejected or times out
    arm() { const j = this.jet; if (!j || this.kind !== 'approach' || j.ground) return; j.armed = !j.armed; if (!j.armed) { j.lat = 'HDG'; if (j.vert === 'GS') { j.vert = 'ALT'; j.sel.level = Math.max(10, Math.round(j.fl / 5) * 5); } } else { j.ap = true; j.sel.speed = Math.min(j.sel.speed, 160); this.did('arm'); } }
    line() { const m = this.me; if (!m || m.ph !== 'hold' || this.kind !== 'departure') return; if (!this.clear.line) this.fault('Entered the runway without clearance'); else if (this.behind && !this.passed(this.behind)) this.fault('Lined up before the landing aircraft had passed'); m.ph = 'line'; this.jet.until = this.dep.len; this.did('line'); }
    go() { const m = this.me; if (!m || !['hold', 'line', 'lined'].includes(m.ph) || m.go) return; if (m.ph === 'hold') this.line(); if (!this.clear.go) { this.fault('Started take-off without clearance'); const q = this.rows.find(r => r.wrong && r.heard === 'takeoff' && r.alerted != null && r.reply === 'no reply'); if (q) q.reply = 'followed'; } m.go = true; this.did('go'); }
    around() { const j = this.jet; if (!j) return; if (this.kind === 'departure') { if (m_roll(this)) { j.vert = 'STOP'; j.brake = 3.6; this.did('stop'); } return; } if (j.path || (j.ground && j.v < 45) || j.vert === 'TOGA') return; j.goAround(); this.me.round = true; this.wentAround = true; this.did('around'); }
    reject() { if (this.alert) this.answer('rejected'); }
    answer(how) { const r = this.alert; r.reply = how; this.alert = null; this.onClear(how); }
    // ---- your aircraft
    fly(dt) {
      const j = this.jet, m = this.me, w = j.where; j.step(dt); this.sync();
      if (this.kind === 'approach') {
        if (j.vert === 'GS' || j.vert === 'ALT' && j.armed || !j.ap) { const n = w.d / 1852; j.flaps = Math.max(j.flaps, n < 4.3 ? 4 : n < 5.6 ? 3 : n < 8 ? 2 : 1); if (n < 5.8) j.gear = 1; if (n < 4.1 && !this.slowed) { this.slowed = true; j.sel.speed = Math.min(j.sel.speed, 140); } }
        if (j.vert === 'TOGA' && j.ra > 15 && j.vs > 1) { j.gear = 0; } if (this.wentAround && j.ra > 300) j.flaps = Math.min(j.flaps, 1);
        if (j.td && m.ph === 'final' && j.ground) {
          m.ph = 'land'; const { at, right, gear } = j.td; if (!gear) return this.end('crash', 'Landed with the wheels up'); if (Math.abs(right) > this.L.width / 2 || at < this.L.begin || at > this.L.stop) return this.end('crash', 'Touched down off the runway');
          if (!this.clear.land) this.fault(m.round ? 'Landed after being told to go around' : 'Landed without clearance');
          const e = this.arr.filter(q => q.at > w.a + (j.v * j.v - 576) / 5.6), pick = e.length ? e.reduce((a, b) => b.at < a.at ? b : a) : this.arr.reduce((a, b) => b.at > a.at ? b : a); this.exit = pick; j.brake = clamp((j.v * j.v - 484) / 2 / Math.max(60, pick.at - w.a), 1, 3.2); }
        if (m.ph === 'land' && j.vert === 'ROLL') { if (j.v < 22) j.brake = 0; if (w.a >= this.exit.at && j.v < 34) { const p = this.exit.path.point(w.a - this.exit.at); j.follow(this.exit.path, w.a - this.exit.at, [j.x - p[0], j.y - p[1]]); j.until = this.exit.path.len; j.vmax = 14; m.ph = 'exit'; m.path = this.exit.path; } else if (w.a > this.L.stop - 60) return this.end('late', 'Ran out of runway'); }
        if (m.ph === 'exit' && Math.abs(this.L.along(j.x, j.y)[1]) > 75) { this.offAt = this.offAt || this.t; j.vmax = 9; if (this.t > this.offAt + 7) return this.end('landed', 'Landed and clear of the runway'); }
        if (this.wentAround && !j.ground && j.ra > 760) return this.end('around', 'Went around safely');
        if (m.ph === 'final' && !j.ground && !this.wentAround && (w.a > 2500 || Math.abs(w.right) > 7000 || w.d > 26000)) return this.end('lost', 'Left the approach');
        if (this.wentAround && (m.ph === 'final' || m.ph === 'land') && !j.ground) m.ph = 'climb';
        if (m.ph === 'climb' && j.ground) { if (!j.td.gear) return this.end('crash', 'Touched down with the wheels up'); if (Math.abs(w.right) > this.L.width / 2 || w.a < this.L.begin) return this.end('crash', 'Hit the ground during the go-around'); if (w.a > this.L.stop || j.v < 1) return this.end('late', 'Ran out of runway'); }
      } else {
        const lead = this.planes.filter(p => (p.ph === 'taxi' || p.ph === 'hold') && p !== m && p.s > m.s).sort((a, b) => a.s - b.s)[0];
        if (m.ph === 'taxi') { j.until = Math.min(this.hold, lead ? lead.s - 78 : this.hold); if (j.until < j.s) j.until = j.s; if (m.s > this.hold - 1) m.ph = 'hold'; } if (m.ph === 'taxi' || m.ph === 'hold') this.waited = this.t;
        if (m.ph === 'line' && this.dep.len - j.s < 1) m.ph = 'lined';
        if (this.behind && !this.behindAt && this.passed(this.behind)) this.behindAt = this.t;
        if (m.ph === 'lined' && m.go && j.path) { j.path = null; j.toga(); m.ph = 'roll'; m.a = w.a; this.lastRoll = this.t; }
        if (m.ph === 'roll') { m.a = w.a; if (this.event === 'blocked' && this.clear.go && !this.vehicle && j.v > 24) this.vehicle = { a: w.a + 1500, right: 95, v: 9 };
          if (this.vehicle && !this.stopCall && j.v > 33) { this.stopCall = true; this.clear.go = false; this.say(m.cs, `stop immediately, ${m.cs}, stop immediately`, 'stop'); }
          if (!j.ground) { m.ph = 'climb'; if (this.stopCall) this.fault('Took off after being told to stop'); } else if (j.vert === 'STOP' && j.v === 0) return this.end('stopped', 'Stopped on the runway'); else if (w.a > this.D.stop) return this.end('late', 'Ran out of runway'); }
        if (m.ph === 'climb') { if (j.ra > 15) j.gear = 0; if (j.ra > 450) { j.flaps = Math.min(j.flaps, 1); } if (j.ground) return this.end('crash', 'Came back down'); if (j.ra > 760) return this.end('away', 'Airborne and climbing away'); }
      }
    }
    end(how, text) { this.over = { how, text }; if (this.alert) this.answer('no reply'); if (['crash', 'late', 'lost'].includes(how)) this.fault(text); this.onOver(this.over); }
    step(dt) {
      if (this.over) return; this.t += dt; const S = this.planes;
      const q = S.filter(p => p.ph === 'taxi' || p.ph === 'hold').sort((a, b) => b.s - a.s); q.forEach((p, i) => { if (!p.own) p.until = i ? Math.max(p.s, q[i - 1].s - (q[i - 1].wide ? 92 : 76)) : this.hold; });
      for (const p of S) if (!p.own) this.move(p, dt); if (this.jet) { this.fly(dt); if (this.over) return; }
      if (this.vehicle) { const v = this.vehicle; v.right += clamp(-4 - v.right, -v.v * dt, 0); }
      const r = this.row; if (r && r.alerted == null && this.t - r.t >= DELAY[this.assistant] && r.kind !== 'hold') { r.alerted = +(this.t - r.t).toFixed(1); this.alert = r; this.onAlert(r); } if (this.alert && this.t - this.alert.t > this.alert.alerted + 9) this.answer(this.alert.wrong ? 'no reply' : 'heard');
      if (this.t >= this.sec) { this.sec += .5; this.tower();
        if (this.event === 'blocked' && this.kind === 'approach' && !this.blocker) { const p = S.filter(x => x.ph === 'final' && x.a > this.me.a).sort((a, b) => a.a - b.a)[0]; if (p && this.me.a > -13000) { p.slow = 1e9; this.blocker = p; } } if (this.blocker && this.wentAround && this.blocker.slow > 1e8) this.blocker.slow = this.t + 25;
        this.planes = S.filter(p => p.gone == null || this.t < p.gone); const far = Math.min(...this.planes.filter(p => p.ph === 'final').map(p => p.a), -9000); if (far > -32000) this.land(-far + this.gap); const tail = q[q.length - 1]; if (q.length < 5 && (!tail || tail.s > 170)) { const p = this.queue(0); p.until = 0; }
        if (this.jet && !this.jet.ground) for (const p of this.planes) if (!p.own && p.h > this.elev + 5) this.minSep = Math.min(this.minSep, Math.hypot(p.x - this.jet.x, p.y - this.jet.y, p.h - this.jet.h) / 1852); }
    }
    get list() { return this.planes.filter(p => !p.own); }
    // the one thing to know right now
    get hint() {
      const j = this.jet, m = this.me; if (!j) return `${this.ap.name}: ${this.mixed ? `landing and departing on ${this.L.name}` : `landing ${this.L.name}, departing ${this.D.name}`}`;
      if (this.kind === 'approach') { const d = j.dev; if (this.wentAround) return 'Going around'; if (j.ground) return m.ph === 'exit' ? 'Taxiing off the runway' : 'Braking'; const n = d.dme.toFixed(1) + ' nm to the runway'; return !j.armed && d.dme > 2 && j.ap ? `${n}. Press Approach to follow the beam` : j.vert === 'ALT' && j.armed ? `${n}. Beam armed` : !j.ap && Math.abs(d.gs) > .7 && d.dme > .5 ? `${n}. ${d.gs > 0 ? 'Too high' : 'Too low'}` : n; }
      if (m.ph === 'taxi' || m.ph === 'hold') { const n = this.planes.filter(p => (p.ph === 'taxi' || p.ph === 'hold') && p.s > m.s).length + 1; return n > 1 ? `Number ${n} in the queue` : this.clear.line ? (this.behind && !this.passed(this.behind) ? 'Wait for the landing aircraft, then line up' : 'Cleared to line up') : `Hold at ${this.ap.dep.hold}`; }
      return m.ph === 'line' ? 'Lining up' : m.ph === 'lined' ? (this.clear.go ? 'Cleared for take-off' : 'Wait on the runway') : m.ph === 'roll' ? (j.vert === 'STOP' ? 'Stopping' : !j.ap && j.cas > 138 ? 'Pull up: down arrow' : 'Take-off') : 'Climbing'; }
  }
  const m_roll = f => f.me.ph === 'roll' && f.jet.ground && f.jet.vert === 'TOGA';
  root.Airport = { AirportJet, Field, Path, Runway, SAYS, DO, DELAY, OWN };
})(typeof window === 'undefined' ? globalThis : window);
