// Reactive controller. It sees radar (position, level, heading, speed), not the cockpit's settings.
// Each second it checks, in order: is the pilot doing what was cleared, is anyone in the way, what comes next.
// The Unity file ReactiveController.cs mirrors this one.
(function (root) {
  const { wrap, clamp } = root.Core, NM = 1852, DEG = Math.PI / 180, FLS = 9.5 / 30.48;   // climb rate in levels per second
  const h3 = h => String(((Math.round(h) % 360) + 360) % 360 || 360).padStart(3, '0');
  class Controller {
    // route: [{x,y}] still to fly, exit: level wanted, start: {heading, level, speed} already cleared
    constructor(call, route, exit, start) {
      this.call = call; this.route = route.slice(); this.exit = exit; this.cleared = { ...start };
      this.t = 0; this.lastCall = -26; this.last = null; this.turn = 0; this.prevHdg = null; this.bans = []; this.since = { heading: -99, level: -99, speed: -99 };
      this.stage = { heading: 0, level: 0, speed: 0 }; this.asked = null; this.ordered = {}; this.side = 0;
    }
    phrase(cs, kind, v, from) {
      return kind === 'heading' ? `${cs} fly heading ${h3(v)} degrees` : kind === 'speed' ? `${cs} fly speed ${v} knots` : `${cs} ${v > from ? 'climb' : v < from ? 'descend' : 'maintain'} flight level ${v}`;
    }
    // ownship path if it flies these values; traffic keeps its present track and climb
    probe(o, list, heading, level, horizon = 330) {
      let x = o.x, y = o.y, fl = o.fl, hdg = o.hdg, worst = 99, when = Infinity, who = null; const dt = 6;
      for (let t = 0; t <= horizon; t += dt) {
        for (const a of list) {
          const df = Math.abs(a.fl + a.vfl * Math.min(t, 60) - fl); if (df >= 9.5) continue;
          const d = Math.hypot(a.x + a.vx * t - x, a.y + a.vy * t - y) / NM;
          if (d < worst) worst = d; if (d < 7 && when === Infinity) { when = t; who = a; }
        }
        hdg += clamp(wrap(heading - hdg), -1.1 * dt, 1.1 * dt); fl += clamp(level - fl, -FLS * dt, FLS * dt);
        x += o.v * Math.sin(hdg * DEG) * dt; y += o.v * Math.cos(hdg * DEG) * dt;
      }
      return { worst, when, who };
    }
    banned(kind, v) { return this.bans.some(b => b.kind === kind && b.value === v && this.t < b.until); }
    order(kind, value, reason, from, text) {
      const was = this.cleared[kind]; if (kind === 'level') this.side = Math.abs(value - from) < 3 ? 0 : Math.sign(value - from); this.cleared[kind] = value; this.lastCall = this.t;
      if (reason === 'check' || reason === 'repeat') this.stage[kind]++; else this.stage[kind] = 0;
      this.since[kind] = this.t; this.last = { cs: this.call, kind, value, reason, was, text: text || this.phrase(this.call, kind, value, from) };
      return this.last;
    }
    other(a, value) { this.lastCall = this.t; this.ordered[a.cs] = this.t; return { cs: a.cs, kind: 'level', value, reason: 'conflict', was: a.fl, text: this.phrase(a.cs, 'level', value, a.fl) }; }
    unable() { const l = this.last; if (!l || l.reason === 'unable') return false; this.bans.push({ kind: l.kind, value: l.value, until: this.t + 240 }); this.cleared[l.kind] = l.was; this.stage[l.kind] = 0; l.reason = 'unable'; this.lastCall = this.t - 22; return true; }
    request(dir) { this.asked = dir; this.lastCall = Math.min(this.lastCall, this.t - 9); }
    // is the aircraft at, or moving towards, what it was cleared to?
    drift(o) {
      const c = this.cleared, w = k => this.t - this.since[k], out = [], dl = c.level - o.fl, dh = wrap(c.heading - o.hdg), ds = c.speed - o.cas;
      const through = this.side !== 0 && dl * this.side < -3;            // flew through the cleared level
      if ((w('level') > 24 || through) && Math.abs(dl) > 3 && !(o.vfl * Math.sign(dl) > .08)) out.push('level');
      if (w('heading') > 24 && Math.abs(dh) > 8 && !(this.turn * Math.sign(dh) > .3)) out.push('heading');
      if (w('speed') > 45 && Math.abs(ds) > 9 && !(ds > 0 && o.mach > .785) && !(o.acc * Math.sign(ds) > .05)) out.push('speed');
      return out;
    }
    // o: {x,y,fl,hdg,cas,mach,v,vfl,acc}  list: [{cs,x,y,fl,vx,vy,vfl}]  movable: may the controller move other traffic?
    step(t, o, list, movable) {
      this.t = t; this.turn = this.prevHdg == null ? 0 : wrap(o.hdg - this.prevHdg); this.prevHdg = o.hdg;
      while (this.route.length > 1 && Math.hypot(this.route[0].x - o.x, this.route[0].y - o.y) < 6 * NM) this.route.shift();
      const c = this.cleared, quiet = t - this.lastCall, off = this.drift(o);
      const asFlown = off.length ? this.probe(o, list, off.includes('heading') ? o.hdg : c.heading, off.includes('level') ? o.fl : c.level) : this.probe(o, list, c.heading, c.level);
      // 1. a conflict the pilot is not fixing: move the other aircraft if we can
      if (quiet >= 7 && off.length && asFlown.when < 150 && movable && t - (this.ordered[asFlown.who.cs] ?? -999) > 60) {
        const a = asFlown.who, up = Math.round(a.fl / 10) * 10 + (a.fl >= o.fl ? 10 : -10); return this.other(a, up);
      }
      // 2. not doing what was cleared: ask, then say it again
      if (off.length && quiet >= (this.stage[off[0]] > 2 ? 45 : this.stage[off[0]] ? 14 : 7)) {
        const k = off[0]; if (this.stage[k] === 0) return this.order(k, c[k], 'check', o.fl, `${this.call} confirm ${k === 'level' ? 'flight level ' + c[k] : k === 'heading' ? 'heading ' + h3(c[k]) + ' degrees' : 'speed ' + c[k] + ' knots'}`);
        return this.order(k, c[k], 'repeat', o.fl, this.phrase(this.call, k, c[k], o.fl).replace(this.call, this.call + ' I say again,'));
      }
      // 3. a conflict on the cleared path
      const path = this.probe(o, list, c.heading, c.level);
      if (path.when < 270 && quiet >= (this.last && this.last.reason === 'conflict' ? 30 : path.when < 100 ? 8 : 18)) {
        let best = null; const at = Math.round(o.fl / 10) * 10;
        const consider = (kind, v, cost) => { if (this.banned(kind, v) || v === c[kind]) return; const p = this.probe(o, list, kind === 'heading' ? v : c.heading, kind === 'level' ? v : c.level); if (p.when < 270) cost += 100 - p.worst; if (!best || cost < best.cost) best = { kind, v, cost }; };
        for (const l of new Set([at, at + 10, at - 10, at + 20, at - 20, c.level - 10, c.level + 10])) if (l >= 200 && l <= 390) consider('level', l, Math.abs(l - c.level) / 10 + (Math.abs(l - this.exit) > Math.abs(c.level - this.exit) ? .5 : 0));
        for (const d of [15, -15, 25, -25, 40, -40]) consider('heading', (Math.round((c.heading + d) / 5) * 5 + 360) % 360, Math.abs(d) / 12);
        if (best && best.cost < 100 - path.worst + 5) return this.order(best.kind, best.v, 'conflict', o.fl);
      }
      // 4. an answer to a request for another level
      if (this.asked && quiet >= 9) {
        const v = clamp(c.level + this.asked * 10, 200, 390), ok = v !== c.level && this.probe(o, list, c.heading, v).when > 270;
        if (ok) { this.exit = this.asked < 0 ? v : Math.max(this.exit, v); this.asked = null; return this.order('level', v, 'request', o.fl); }
        this.asked = null; return this.order('level', c.level, 'request', o.fl, `${this.call} negative, maintain flight level ${c.level}`);
      }
      // 5. the next step of the plan
      if (quiet >= 38) {
        const p = this.route[0], near = Math.hypot(p.x - o.x, p.y - o.y) < 14 * NM, want = (Math.round(Math.atan2(p.x - o.x, p.y - o.y) / DEG / 5) * 5 + 360) % 360, free = (h, l) => this.probe(o, list, h, l).when > 270;
        const heading = () => Math.abs(wrap(want - c.heading)) >= (near ? 20 : 5) && !this.banned('heading', want) && free(want, c.level) ? ['heading', want] : null;
        const level = () => { for (const n of [20, 10]) { const d = Math.sign(this.exit - c.level), v = c.level + d * Math.min(n, Math.abs(this.exit - c.level)); if (d && !this.banned('level', v) && Math.abs(o.fl - c.level) < 3 && free(c.heading, v)) return ['level', v]; } return null; };
        const speed = () => { const high = o.fl > 325, v = high ? (c.speed > 250 ? 250 : 265) : c.speed >= 285 ? 270 : 290; return t - this.since.speed > 110 && !this.banned('speed', v) ? ['speed', v] : null; };
        const order = { level: [heading, speed, level], heading: [level, speed, heading], speed: [level, heading, speed] }[this.last ? this.last.kind : 'speed'];
        for (const f of order) { const r = f(); if (r) return this.order(r[0], r[1], 'plan', o.fl); }
      }
      return null;
    }
  }
  root.Controller = Controller;
})(typeof window === 'undefined' ? globalThis : window);
