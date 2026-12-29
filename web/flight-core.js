// Flight model, autopilot and assistant. No rendering here; the Unity C# files mirror this one.
(function (root) {
  const G = 9.80665, KT = 0.514444, FT = 0.3048, R = Math.PI / 180;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const wrap = d => ((d + 540) % 360 + 360) % 360 - 180;      // degrees, -180..180
  function atmos(h) {                                          // ISA troposphere, then isothermal
    const T = Math.max(216.65, 288.15 - 0.0065 * h);
    let p = 101325 * Math.pow(Math.max(216.65, Math.min(288.15, 288.15 - 0.0065 * Math.min(h, 11000))) / 288.15, 5.25588);
    if (h > 11000) p *= Math.exp(-G * (h - 11000) / (287.053 * 216.65));
    return { p, rho: p / (287.053 * T), a: Math.sqrt(1.4 * 287.053 * T) };
  }
  function tasFromCas(cas, h) {
    const { p, a } = atmos(h);
    const qc = 101325 * (Math.pow(1 + 0.2 * Math.pow(cas / 340.294, 2), 3.5) - 1);
    return a * Math.sqrt(5 * (Math.pow(qc / p + 1, 1 / 3.5) - 1));
  }
  function casFromTas(tas, h) {
    const { p, a } = atmos(h);
    const qc = p * (Math.pow(1 + 0.2 * Math.pow(tas / a, 2), 3.5) - 1);
    return 340.294 * Math.sqrt(5 * (Math.pow(qc / 101325 + 1, 1 / 3.5) - 1));
  }
  // Generic medium twin jet, rounded figures.
  const P = { m: 64000, S: 122, cd0: 0.022, k: 0.042, clMax: 1.35, thrust: 235000 };

  class Aircraft {
    constructor(s) {
      this.x = s.x; this.y = s.y; this.h = s.fl * 100 * FT; this.psi = s.hdg * R;
      this.gamma = 0; this.phi = 0; this.alpha = 0.03; this.power = 0.6; this.vs = 0;
      this.v = tasFromCas(s.cas * KT, this.h);
      this.sel = { heading: s.hdg, level: s.fl, speed: s.cas };
      this.ap = true; this.stick = { x: 0, y: 0 }; this.stall = false;
    }
    get cas() { return casFromTas(this.v, this.h) / KT; }
    get mach() { return this.v / atmos(this.h).a; }
    get fl() { return this.h / FT / 100; }
    get heading() { return (this.psi / R % 360 + 360) % 360; }
    step(dt) {
      const { rho, a } = atmos(this.h), q = 0.5 * rho * this.v * this.v;
      let phiCmd, gCmd; const ai = this.ap && this.neural && root.NeuralPilot;
      if (ai) { this.nt = (this.nt || 0) - dt; if (this.nt <= 0) { this.nt += .05; this.nn = root.NeuralPilot.fly(this); } } else this.nt = 0;
      const st = ai ? this.nn : this.stick;                      // the network moves the stick 20 times a second
      if (this.ap && !ai) {
        phiCmd = clamp(wrap(this.sel.heading - this.heading) * 1.2, -25, 25) * R;
        const dh = this.sel.level * 100 * FT - this.h;
        gCmd = Math.asin(clamp(clamp(dh * 0.09, -9.5, 9.5) / this.v, -0.2, 0.2));
      } else {                                                 // stick commands roll rate and path rate
        phiCmd = clamp(this.phi + st.x * 0.6, -60 * R, 60 * R);
        if (!st.x && Math.abs(this.phi) < 3 * R) phiCmd = 0;
        gCmd = clamp(this.gamma + st.y * 0.06, -20 * R, 20 * R);
      }
      const rate = this.ap && !ai ? 5 * R : 15 * R;
      this.phi += clamp((phiCmd - this.phi) * 1.5, -rate, rate) * dt;
      // load factor needed for the commanded path, limited by lift available
      const nzMax = Math.min(2.5, q * P.S * P.clMax / (P.m * G));
      let nz = (Math.cos(this.gamma) + this.v / G * (gCmd - this.gamma) * 0.5) / Math.cos(this.phi);
      this.stall = nz > nzMax && nzMax < 1.15;
      nz = clamp(nz, -0.5, nzMax);
      const cl = nz * P.m * G / (q * P.S), drag = q * P.S * (P.cd0 + P.k * cl * cl);
      const tMax = P.thrust * Math.pow(rho / 1.225, 0.75);
      const vCmd = Math.min(tasFromCas(this.sel.speed * KT, this.h), 0.80 * a);   // Mach limit
      const want = drag + P.m * (G * Math.sin(this.gamma) + clamp((vCmd - this.v) * 0.12, -0.6, 0.6));
      this.power += (clamp(want / tMax, 0.04, 1) - this.power) * Math.min(1, dt / 1.8);
      this.v = Math.max(60, this.v + ((this.power * tMax - drag) / P.m - G * Math.sin(this.gamma)) * dt);
      this.gamma += G / this.v * (nz * Math.cos(this.phi) - Math.cos(this.gamma)) * dt;
      this.psi += G * nz * Math.sin(this.phi) / (this.v * Math.cos(this.gamma)) * dt;
      this.alpha += ((cl - 0.25) / 5.5 - this.alpha) * Math.min(1, dt * 2);
      this.x += this.v * Math.cos(this.gamma) * Math.sin(this.psi) * dt;
      this.y += this.v * Math.cos(this.gamma) * Math.cos(this.psi) * dt;
      this.vs = this.v * Math.sin(this.gamma);
      this.h = Math.max(0, this.h + this.vs * dt);
    }
  }

  // The assistant only knows what it heard. It speaks when the dialled value disagrees with that.
  const DELAY = { off: Infinity, early: 3, late: 14 };        // seconds; early and late can be set per study
  class Trial {
    constructor(own, calls, condition, start, delays) {
      this.delay = { ...DELAY, ...delays }[condition];
      this.own = own; this.calls = calls; this.condition = condition; this.t = 0; this.next = 0;
      this.current = null; this.alert = null; this.rows = []; this.minSep = Infinity; this.sepLost = false;
      this.cleared = { heading: start.hdg, level: start.fl, speed: start.cas };
      this.onCall = this.onAlert = this.onClear = () => {};
    }
    same(kind, a, b) { return kind === 'heading' ? wrap(a - b) === 0 : a === b; }
    step(dt) {
      this.t += dt;
      const c = this.calls[this.next];
      if (c && this.t >= c.t) { this.hear(c); this.next++; }
      const r = this.current; if (!r) return;
      const el = this.t - r.t0, v = this.own.sel[r.kind];
      if (!r.mine) return;
      if (this.same(r.kind, v, r.value)) { if (r.okAt == null && !r.already) r.okAt = el; } else { r.okAt = null; r.already = false; }
      if (!r.alerted && el >= this.delay && !r.unable && !this.same(r.kind, v, r.heard)) {
        r.alerted = el; r.before = v; this.alert = r; this.onAlert(r);
      }
      if (this.alert === r && this.same(r.kind, v, r.heard)) this.endAlert('followed');
    }
    hear(c) { this.close(); this.open(c); }
    open(c) {
      const mine = c.cs === this.ownCall, was = this.cleared[c.kind];
      if (mine) this.cleared[c.kind] = c.value;
      this.current = { ...c, mine, was, t0: this.t, start: { ...this.own.sel }, already: mine && this.same(c.kind, this.own.sel[c.kind], c.value), unable: false, okAt: null, alerted: null, reply: '', sayAgain: 0, inputs: 0 };
      this.onCall(this.current);
    }
    unable() { const r = this.current; if (r && r.mine) { r.unable = true; this.cleared[r.kind] = r.was;    // a refused clearance never applied
      this.endAlert('unable'); } }
    endAlert(how) { if (!this.alert) return; this.alert.reply = how; this.alert.replyAt = this.t - this.alert.t0; this.alert = null; this.onClear(how); }
    close() {
      const r = this.current; if (!r) return;
      if (this.alert === r) this.endAlert('no reply');
      const s = this.own.sel;
      r.final = s[r.kind]; r.open = this.t - r.t0;
      r.correct = r.mine && !r.unable ? this.same(r.kind, r.final, r.value)
        : ['heading', 'level', 'speed'].every(k => this.same(k, s[k], r.start[k]));
      this.rows.push(r); this.current = null;
    }
    separation(list) {                                         // [{x,y,h}] of traffic now
      for (const a of list) {
        const nm = Math.hypot(a.x - this.own.x, a.y - this.own.y) / 1852, ft = Math.abs(a.h - this.own.h) / FT;
        if (ft < 1000 - 50) { this.minSep = Math.min(this.minSep, nm); if (nm < 5) this.sepLost = true; }
      }
    }
  }
  // Six orders: every timing appears equally often in each position; clearance set rotates with it.
  const ORDERS = [['off','early','late'],['early','late','off'],['late','off','early'],['off','late','early'],['late','early','off'],['early','off','late']];
  const plan = (participant, run) => ({ condition: ORDERS[(participant - 1) % 6][run - 1], set: 'ABC'[(Math.floor((participant - 1) / 6) + run - 1) % 3] });

  root.Core = { Aircraft, Trial, plan, wrap, clamp, KT, FT, R, tasFromCas, casFromTas, atmos };
})(typeof window === 'undefined' ? globalThis : window);
