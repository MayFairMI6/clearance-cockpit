// The airport in 3D: runways and their markings, taxiways, terminals, parked and moving aircraft, lights.
(function () {
  const { T, world, U, gU, gl, spark, picture } = Cockpit.parts, { R, clamp } = Core, FT = .3048, BEND = 'w.y-=dot(w.xz,w.xz)/12742000.;';
  const NOISE = 'float h(vec2 a){a=fract(a*vec2(.1031,.1030));a+=dot(a,a.yx+33.33);return fract((a.x+a.y)*a.x);}float n(vec2 a){vec2 i=floor(a),f=fract(a);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}';
  const HAZE = 'float d=length(v),a=1.-exp(-d/mix(125000.,210000.,dark));gl_FragColor=vec4(mix(L,haze,a),1.);';
  const attr = (g, k, a, n) => g.setAttribute(k, new T.BufferAttribute(new Float32Array(a), n));
  // flat paint on the ground, in the order it is laid down. It ignores depth, so nothing flickers
  const paintMat = new T.ShaderMaterial({ uniforms: U, depthTest: false, depthWrite: false, side: T.DoubleSide,
    vertexShader: `attribute vec3 c;attribute float glow;varying vec3 k,v;varying float g;varying vec2 p;void main(){k=c;g=glow;p=position.xz;vec4 w=modelMatrix*vec4(position,1.);${BEND}v=w.xyz-cameraPosition;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: `precision highp float;varying vec3 k,v;varying float g;varying vec2 p;uniform vec3 haze;uniform float lit,dark;${NOISE}void main(){float q=length(v);vec3 f=k*(1.+.16*(n(p/1.7)-.5)*exp(-q/200.)+.14*(n(p/23.)-.5)*exp(-q/3000.));vec3 L=f*(lit*mix(vec3(1.),vec3(1.12,.94,.8),clamp(1.-lit,0.,1.)*(1.-dark))+dark*g*vec3(1.1,.9,.62));${HAZE}}` });
  const wallMat = new T.ShaderMaterial({ uniforms: U, side: T.DoubleSide,
    vertexShader: `attribute vec3 c;attribute vec3 q;varying vec3 k,v,m,e;void main(){k=c;e=q;m=normal;vec4 w=modelMatrix*vec4(position,1.);${BEND}v=w.xyz-cameraPosition;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: `precision highp float;varying vec3 k,v,m,e;uniform vec3 sun,haze;uniform float lit,dark;${NOISE}void main(){vec3 L=k;float w=0.,on=0.;if(e.z>.5){float s=e.z>1.5?3.6:4.4;vec2 c=vec2(e.x/(e.z>1.5?3.:2.2),e.y/s);w=step(.24,fract(c.y))*step(fract(c.y),.86)*step(.09,fract(c.x));w*=1.-smoothstep(700.,2600.,length(v))*.6;L=mix(k,vec3(.20,.29,.36),w*.85);on=step(e.z>1.5?.55:.25,h(floor(c)));}
      float s=.62+.48*max(dot(normalize(m),normalize(sun)),0.);L*=s*lit;L+=dark*(k*.05+w*on*vec3(.95,.74,.42)*.75);${HAZE}}` });
  const dotMat = new T.ShaderMaterial({ uniforms: Object.assign({ dpr: { value: 1 }, day: { value: .5 } }, U), transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: `attribute vec4 c;uniform float dpr,dark,day;varying vec4 k;void main(){vec4 w=modelMatrix*vec4(position,1.);${BEND}float d=distance(w.xyz,cameraPosition);k=vec4(c.rgb,mix(c.a*day,1.,dark)*exp(-d/22000.));gl_Position=projectionMatrix*viewMatrix*w;gl_PointSize=dpr*clamp(mix(900.,1500.,dark)/d*(.5+c.a),1.6,9.);}`,
    fragmentShader: 'varying vec4 k;void main(){float r=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(k.rgb,k.a*(1.-smoothstep(.35,1.,r)));}' });

  // one airliner, 37 m long, nose towards -z. Wide-bodies are the same shape, larger
  const shapes = (() => {
    const make = () => ({ p: [], c: [] }), body = make(), fin = make(), gear = make();
    const tri = (g, c, a, b, d) => { g.p.push(...a, ...b, ...d); g.c.push(...c, ...c, ...c); }, quad = (g, c, a, b, d, e) => { tri(g, c, a, b, d); tri(g, c, a, d, e); };
    const W = [.95, .95, .94], B = [.72, .74, .77], K = [.10, .12, .15], M = [.62, .65, .68];
    const prof = [[0, .06, -.35], [.5, .62, -.3], [1.4, 1.08, -.2], [2.8, 1.55, -.08], [4.6, 1.88, 0], [6.5, 1.97, 0], [24, 1.97, 0], [28, 1.72, .22], [32, 1.15, .72], [35.5, .55, 1.15], [37, .16, 1.35]], N = 20;
    const ring = i => { const [z, r, y] = prof[i]; return Array.from({ length: N }, (_, j) => { const t = j / N * 2 * Math.PI; return [Math.sin(t) * r, y + Math.cos(t) * r * 1.03, z - 18]; }); };
    for (let i = 0; i < prof.length - 1; i++) { const a = ring(i), b = ring(i + 1); for (let j = 0; j < N; j++) { const k = (j + 1) % N; quad(body, j >= 7 && j < 13 ? B : W, a[j], b[j], b[k], a[k]); } }
    const slab = (g, c, s, root, tip) => { const [x0, y0, z0, l0, t0] = root, [x1, y1, z1, l1, t1] = tip, P = (x, y, z) => [x * s, y, z - 18]; const A = P(x0, y0 + t0, z0 + l0 * .3), a = P(x0, y0 - t0, z0 + l0 * .3), F = P(x0, y0, z0), E = P(x0, y0, z0 + l0), C = P(x1, y1 + t1, z1 + l1 * .3), d = P(x1, y1 - t1, z1 + l1 * .3), f = P(x1, y1, z1), e = P(x1, y1, z1 + l1); quad(g, c, F, f, C, A); quad(g, c, A, C, e, E); quad(g, c, F, a, d, f); quad(g, c, a, E, e, d); };
    for (const s of [-1, 1]) { slab(body, M, s, [1.2, -1.0, 11.8, 7.4, .5], [6.2, -.55, 14.6, 4.2, .32]); slab(body, M, s, [6.2, -.55, 14.6, 4.2, .32], [17, .55, 20.6, 1.5, .1]); slab(body, W, s, [17, .55, 20.6, 1.5, .1], [17.3, 2.5, 22, .7, .05]); slab(body, W, s, [.5, 1.1, 31.6, 3.6, .2], [6.2, 1.6, 34.6, 1.5, .08]);
      const ex = s * 5.75, r = 1.12, Q = 14, e = (t, z, q) => [ex + Math.sin(t) * q, -2.05 + Math.cos(t) * q, z - 18]; for (let j = 0; j < Q; j++) { const a = j / Q * 6.2832, b = (j + 1) / Q * 6.2832; quad(fin, [1, 1, 1], e(a, 11.6, r), e(a, 14.2, r), e(b, 14.2, r), e(b, 11.6, r)); quad(body, M, e(a, 14.2, r), e(a, 16.4, .62), e(b, 16.4, .62), e(b, 14.2, r)); tri(body, K, e(0, 11.9, 0), e(a, 11.7, r * .93), e(b, 11.7, r * .93)); }
      for (let i = 0; i < 34; i++) { const z = 7.2 + i * .53, x = s * 1.985; quad(body, K, [x, .32, z - 18], [x, .32, z + .26 - 18], [x * .965, .72, z + .26 - 18], [x * .965, .72, z - 18]); }
      quad(body, K, [s * .08, .92, -16.05], [s * 1.0, .72, -15.6], [s * .88, 1.32, -14.75], [s * .08, 1.52, -15.0]); quad(body, K, [s * 1.06, .7, -15.5], [s * 1.5, .5, -14.3], [s * 1.32, 1.05, -14.0], [s * .95, 1.3, -14.7]); }
    { const v = (y, z, x) => [x, y, z - 18], a = .16; for (const s of [-1, 1]) quad(fin, [1, 1, 1], v(1.75, 28.2, s * a), v(1.6, 35, s * a), v(7.6, 36.4, s * .05), v(7.6, 34.2, s * .05)); quad(fin, [1, 1, 1], v(1.75, 28.2, -a), v(1.75, 28.2, a), v(7.6, 34.2, .05), v(7.6, 34.2, -.05)); }
    const cube = (g, c, x, y, z, w, h, l) => { const q = (i, j, k) => [x + i * w / 2, y + j * h / 2, z - 18 + k * l / 2]; for (const s of [-1, 1]) { quad(g, c, q(s, -1, -1), q(s, 1, -1), q(s, 1, 1), q(s, -1, 1)); quad(g, c, q(-1, s, -1), q(1, s, -1), q(1, s, 1), q(-1, s, 1)); quad(g, c, q(-1, -1, s), q(1, -1, s), q(1, 1, s), q(-1, 1, s)); } };
    cube(gear, M, 0, -2.6, 5, .22, 1.6, .22); cube(gear, K, 0, -3.5, 5, .7, .8, .8); for (const s of [-1, 1]) { cube(gear, M, s * 3.8, -2.2, 18.6, .3, 2, .3); cube(gear, K, s * 3.8, -3.3, 18.6, 1.1, 1.2, 1.2); }
    const geo = g => { const b = new T.BufferGeometry(); attr(b, 'position', g.p, 3); attr(b, 'color', g.c, 3); b.computeVertexNormals(); return b; }; return { body: geo(body), fin: geo(fin), gear: geo(gear) }; })();
  const skin = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), TAIL = { BAW: 0x1d3f7d, VIR: 0xb01530, DLH: 0x0d2350, AAL: 0x5f7f9c, SAS: 0x33449c, UAE: 0xa8342c, EZY: 0xe8691b, TOM: 0x4aa3c7, VLG: 0xe0b51f };
  const tailMat = Object.fromEntries(Object.entries(TAIL).map(([k, c]) => [k, new T.MeshLambertMaterial({ color: new T.Color(c).convertSRGBToLinear(), side: T.DoubleSide })]));
  const shade = new T.MeshBasicMaterial({ map: (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), q = g.createRadialGradient(32, 32, 4, 32, 32, 32); q.addColorStop(0, 'rgba(0,0,0,.6)'); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); return new T.CanvasTexture(c); })(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40 });
  function airliner(line) { const g = new T.Group(), a = new T.Group(); a.add(new T.Mesh(shapes.body, skin), new T.Mesh(shapes.fin, tailMat[line] || tailMat.BAW)); const w = new T.Mesh(shapes.gear, skin); a.add(w); g.add(a);
    const lamp = new T.Sprite(new T.SpriteMaterial({ map: spark, transparent: true, depthWrite: false, blending: T.AdditiveBlending })), red = new T.Sprite(new T.SpriteMaterial({ map: spark, color: 0xff3322, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); lamp.position.set(0, -1.6, -13.5); red.position.set(0, 2.5, 0); red.scale.setScalar(3); a.add(lamp, red);
    const sh = new T.Mesh(new T.PlaneGeometry(34, 38), shade); sh.rotation.x = -Math.PI / 2; g.add(sh); a.rotation.order = 'YXZ'; g.userData = { a, gear: w, lamp, red, sh }; return g; }

  // ---- building the ground
  function build(ap) {
    const g = { p: [], c: [], w: [] }, V = (x, y) => g.p.push(x, 0, -y), col = (c, n, w) => { for (let i = 0; i < n; i++) { g.c.push(...c); g.w.push(w); } };
    const quad = (a, b, d, e, c, w = .1) => { for (const q of [a, b, d, a, d, e]) V(...q); col(c, 6, w); };
    const poly = (pts, c, w) => { const f = T.ShapeUtils.triangulateShape(pts.map(p => new T.Vector2(...p)), []); for (const t of f) { for (const i of t) V(...pts[i]); } col(c, f.length * 3, w); };
    const ribbon = (pts, half, c, w, round = true) => { for (let i = 0; i < pts.length - 1; i++) { const [ax, ay] = pts[i], [bx, by] = pts[i + 1], L = Math.hypot(bx - ax, by - ay) || 1, nx = (by - ay) / L * half, ny = -(bx - ax) / L * half; quad([ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny], c, w); } if (round) for (const [x, y] of pts) for (let j = 0; j < 8; j++) { const a = j * .7854, b = a + .7854; V(x, y); V(x + Math.sin(a) * half, y + Math.cos(a) * half); V(x + Math.sin(b) * half, y + Math.cos(b) * half); col(c, 3, w); } };
    const CONC = [.52, .52, .50], TAR = [.33, .345, .35], YEL = [.86, .68, .12], RWY = [.245, .255, .265], WHITE = [.90, .90, .88];
    for (const a of ap.aprons) poly(a, CONC, .42); for (const t of ap.taxi) ribbon(t.p, 12.5, TAR, .12);
    for (const t of ap.taxi) ribbon(t.p, .28, YEL, .3, false); for (const l of ap.lead) ribbon(l, .22, YEL, .4, false);
    const lights = [], dot = (p, h, c, a = .6) => lights.push([p[0], h, -p[1], ...c, a]), RED = [1, .13, .08], GRN = [.15, 1, .35], WHT = [1, .93, .78], AMB = [1, .72, .2], done = new Set();
    const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', L: 'fed', R: 'abfeg/' };
    for (const n in ap.runways) if (!done.has(n)) { const r = new Airport.Runway(n, ap.runways[n]), o = new Airport.Runway(r.other, ap.runways[r.other]); done.add(n); done.add(r.other); const w = r.width / 2, bar = (q, a0, a1, x0, x1, c, e) => quad(q.point(a0, x0), q.point(a1, x0), q.point(a1, x1), q.point(a0, x1), c, e);
      bar(r, r.begin, r.stop, -w - 7, w + 7, TAR, .1); bar(r, r.begin, r.stop, -w, w, RWY, .1); for (const s of [-1, 1]) bar(r, r.begin, r.stop, s * w - .45, s * w + .45, WHITE, .3);
      const live = [ap.land, ap.depart];
      for (const q of [r, o]) {
        for (let i = 0; i < 26; i++) { const x = ((i * 37) % 9 - 4) * 1.3, v = .236 - .02 * (1 - Math.abs(i - 9) / 17); bar(q, 200 + i * 20, 640 + i * 24, x - .8, x + .8, [v, v + .008, v + .016], .08); }        // rubber
        const st = q.width >= 50 ? 8 : 6; for (let i = 0; i < st; i++) for (const s of [-1, 1]) bar(q, 6, 36, s * (3 + i * 2.75), s * (4.8 + i * 2.75), WHITE, .35);
        for (const s of [-1, 1]) { bar(q, 400, 455, s * 9, s * 16, WHITE, .35); for (const [a, m] of [[150, 3], [300, 2], [600, 2], [750, 1], [900, 1]]) for (let i = 0; i < m; i++) bar(q, a, a + 22.5, s * (9 + i * 3), s * (10.8 + i * 3), WHITE, .35); }
        if (q.begin < -60) { for (let a = q.begin + 40; a < -40; a += 60) bar(q, a, a + 30, -.45, .45, WHITE, .3); bar(q, -2, 0, -w, w, WHITE, .35); for (const x of [-15, -5, 5, 15]) { const p = (a, b) => q.point(a, b); quad(p(-20, x - 2.2), p(-9, x), p(-9, x), p(-20, x + 2.2), WHITE, .3); } }
        [...q.name.replace(/[LR]/, '')].concat(q.name.match(/[LR]/) || []).forEach((ch, i) => { const L = i === 2, y0 = L ? 48 : 68, cx = L ? 0 : i ? 4.6 : -4.6, H = 13, X = 2.9, t = 1, sg = { a: [H - 2 * t, H, -X, X], g: [H / 2 - t, H / 2 + t, -X, X], d: [0, 2 * t, -X, X], f: [H / 2, H, -X, -X + 2 * t], b: [H / 2, H, X - 2 * t, X], e: [0, H / 2, -X, -X + 2 * t], c: [0, H / 2, X - 2 * t, X] }; for (const s of SEG[ch]) { if (s === '/') quad(q.point(y0, cx + X - 2), q.point(y0 + H / 2, cx - .6), q.point(y0 + H / 2, cx + 1.4), q.point(y0, cx + X), WHITE, .35); else { const [a0, a1, x0, x1] = sg[s]; bar(q, y0 + a0, y0 + a1, cx + x0, cx + x1, WHITE, .35); } } });
      }
      for (let a = 95; a < o.along(...r.thr)[0] - 95; a += 50) bar(r, a, a + 30, -.45, .45, WHITE, .3);
      if (live.includes(r.name) || live.includes(o.name)) {
        for (let a = r.begin; a <= r.stop; a += 60) for (const s of [-1, 1]) dot(r.point(a, s * (w + 2)), .4, r.stop - a < 600 ? AMB : WHT, .5);
        for (let a = 0; a < r.stop; a += 30) dot(r.point(a, .6), .1, r.stop - a < 300 ? RED : WHT, .12); for (let x = -w; x <= w; x += 3) { dot(r.point(0, x), .3, GRN, .7); dot(r.point(r.stop, x), .3, RED, .6); }
        for (let a = 60; a < 900; a += 60) for (const s of [-1, 1]) for (let i = 0; i < 3; i++) dot(r.point(a, s * (9 + i * 1.5)), .1, WHT, .15);
      }
      if (n === ap.land) { for (let a = 30; a <= 900; a += 30) { const m = a > 600 ? 1 : a > 300 ? 2 : 3; for (let i = 0; i < m; i++) dot(r.point(-a, (i - (m - 1) / 2) * 2), 1 + a * .004, WHT, 1); if (a % 150 === 0) for (let x = 5; x <= 9 + a / 45; x += 2.5) for (const s of [-1, 1]) dot(r.point(-a, s * x), 1 + a * .004, WHT, .9); if (a <= 270) for (const s of [-1, 1]) for (const x of [9, 10.5, 12]) dot(r.point(-a, s * x), 1, RED, .5); } }
    }
    for (const [x, y, h] of ap.holds) { const u = [Math.sin(h * R), Math.cos(h * R)], v = [u[1], -u[0]]; for (const k of [0, .7]) ribbon([[x + v[0] * 11 + u[0] * k, y + v[1] * 11 + u[1] * k], [x - v[0] * 11 + u[0] * k, y - v[1] * 11 + u[1] * k]], .15, YEL, .35, false); }
    for (const l of [ap.dep.taxi.concat(ap.dep.line.slice(1)), ...ap.arr.map(a => a.path)]) { const p = new Airport.Path(l); for (let s = 0; s < p.len; s += 28) dot(p.point(s), .1, GRN, .1); }
    for (const [x, y, h] of ap.stands) { const s = Math.sin(h * R), c = Math.cos(h * R); quad([x + s * 17 + c * 2.5, y + c * 17 - s * 2.5], [x + s * 17 - c * 2.5, y + c * 17 + s * 2.5], [x - s * 17 - c * 2.5, y - c * 17 + s * 2.5], [x - s * 17 + c * 2.5, y - c * 17 - s * 2.5], [.34, .34, .33], .2); }
    const paint = new T.BufferGeometry(); attr(paint, 'position', g.p, 3); attr(paint, 'c', g.c, 3); attr(paint, 'glow', g.w, 1);
    // buildings
    const b = { p: [], n: [], c: [], q: [] }, put = (p, n, c, q) => { b.p.push(...p); b.n.push(...n); b.c.push(...c); b.q.push(...q); };
    const block = (pts, H, wall, roof, kind) => { let A = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; }); if (A < 0) pts = pts.slice().reverse(); let u = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < .1) return; const n = [(q[1] - p[1]) / L, 0, (q[0] - p[0]) / L], P = (a, y, x) => put([a[0], y, -a[1]], n, wall, [u + x, y, kind]); P(p, 0, 0); P(q, 0, L); P(q, H, L); P(p, 0, 0); P(q, H, L); P(p, H, 0); u += L; }); for (const t of T.ShapeUtils.triangulateShape(pts.map(p => new T.Vector2(...p)), [])) for (const i of t) put([pts[i][0], H, -pts[i][1]], [0, 1, 0], roof, [0, 0, 0]); };
    for (const [k, H, pts] of ap.buildings) block(pts, H, k === 'h' ? [.66, .70, .74] : k === 't' ? [.80, .82, .83] : [.68, .66, .62], k === 'h' ? [.60, .63, .66] : [.74, .75, .75], k === 'h' ? 0 : 1);
    for (const [H, pts] of ap.tall) block(pts, H, [.52, .58, .63], [.45, .47, .49], 2);
    { const [x, y, H] = ap.tower, ring = (r, k) => Array.from({ length: k }, (_, i) => [x + Math.sin(i / k * 6.2832) * r, y + Math.cos(i / k * 6.2832) * r]); block(ring(3.4, 12), H - 9, [.82, .83, .83], [.8, .8, .8], 0); block(ring(8.5, 16), H - 7, [.35, .42, .48], [.7, .7, .7], 0); }
    const walls = new T.BufferGeometry(); attr(walls, 'position', b.p, 3); attr(walls, 'normal', b.n, 3); attr(walls, 'c', b.c, 3); attr(walls, 'q', b.q, 3);
    const dots = new T.BufferGeometry(); attr(dots, 'position', lights.flatMap(l => l.slice(0, 3)), 3); attr(dots, 'c', lights.flatMap(l => l.slice(3)), 4);
    const root = new T.Group(), floor = new T.Mesh(paint, paintMat), pts = new T.Points(dots, dotMat); floor.renderOrder = -4; root.add(floor, new T.Mesh(walls, wallMat), pts);
    // parked aircraft: two of every three stands
    const lines = ap.code === 'EGLL' ? ['BAW', 'BAW', 'BAW', 'BAW', 'VIR', 'AAL', 'SAS', 'DLH', 'UAE'] : ['EZY', 'EZY', 'EZY', 'BAW', 'BAW', 'TOM', 'TOM', 'VLG'], used = ap.stands.filter((_, i) => i % 3), body = new T.InstancedMesh(shapes.body, skin, used.length), gear = new T.InstancedMesh(shapes.gear, skin, used.length), fin = new T.InstancedMesh(shapes.fin, new T.MeshLambertMaterial({ side: T.DoubleSide }), used.length), m = new T.Matrix4();
    used.forEach(([x, y, h], i) => { m.makeRotationY(-h * R); m.setPosition(x, 3.9, -y); for (const o of [body, gear, fin]) o.setMatrixAt(i, m); fin.setColorAt(i, new T.Color(TAIL[lines[(i * 5 + (i >> 2)) % lines.length]]).convertSRGBToLinear()); }); for (const o of [body, gear, fin]) { o.frustumCulled = false; root.add(o); }
    // lights that change: the red stop bar at the hold, and the four approach-angle lights beside the runway
    const L = new Airport.Runway(ap.land, ap.runways[ap.land]), tx = new Airport.Path(ap.dep.taxi), e = tx.at(tx.len - 1), live = [], c = Math.cos(e.hdg * R), s = Math.sin(e.hdg * R); for (let i = -5; i <= 5; i++) live.push([e.x + s * 2 + c * i * 2.2, .2, -(e.y + c * 2 - s * i * 2.2)]); const papi = [0, 1, 2, 3].map(i => L.point(300, -(L.width / 2 + 15 + i * 9))); for (const p of papi) live.push([p[0], .8, -p[1]]);
    const lg = new T.BufferGeometry(); attr(lg, 'position', live.flat(), 3); attr(lg, 'c', live.flatMap(() => [1, .1, .05, 1]), 4); root.add(new T.Points(lg, dotMat)); for (const o of root.children) o.frustumCulled = false;
    return { root, live: lg.attributes.c, papi: L.point(300, -(L.width / 2 + 28)) };
  }
  const cache = {}, moving = new Map(), truck = (() => { const g = new T.Group(), y = new T.MeshLambertMaterial({ color: 0xf2c511 }), a = new T.Mesh(new T.BoxGeometry(2.3, 1.6, 5.4), y), b = new T.Mesh(new T.BoxGeometry(2.1, 1.1, 2.6), new T.MeshLambertMaterial({ color: 0x2a3036 })), s = new T.Sprite(new T.SpriteMaterial({ map: spark, color: 0xffa020, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); a.position.y = 1.2; b.position.set(0, 2.4, .3); s.position.y = 3.6; s.scale.setScalar(6); g.add(a, b, s); return g; })();
  window.FieldScene = {
    // sim: an Airport.Field. Hands back what the cockpit needs to draw it
    show(sim) {
      this.hide(); const ap = sim.ap, c = cache[ap.code] || (cache[ap.code] = build(ap)); world.add(c.root); gU.hasFine.value = 0;
      const im = ap.image, on = () => { gU.fineAt.value.set(im.cx, im.cy, im.w, im.h); gU.hasFine.value = 1; }; if (c.tex) { gU.fine.value = c.tex; on(); } else picture(im.file, 'fine', () => { c.tex = gU.fine.value; if (this.sim === sim) on(); }).then(() => { Cockpit.load.note = Cockpit.load.failed ? 'Some scenery did not load. Reload the page to try again.' : ''; });
      dotMat.uniforms.dpr.value = gl.getPixelRatio(); this.sim = sim; this.c = c; this.ap = ap; this.elev = sim.elev; this.focus = null; Cockpit.setField(this); },
    hide() { if (this.c) world.remove(this.c.root); world.remove(truck); for (const m of moving.values()) world.remove(m); moving.clear(); this.sim = this.c = null; gU.hasFine.value = 0; Cockpit.setField(null); },
    draw(O, inside) {
      const { sim, c } = this, t = performance.now() / 1000, look = Cockpit.parts.look, y0 = this.elev - O.h; c.root.position.set(-O.x, y0, O.y); dotMat.uniforms.day.value = look === 'day' ? .55 : .9;
      const seen = new Set(); for (const p of sim.planes) {
        let m = moving.get(p.cs); if (!m) { m = airliner(p.cs.slice(0, 3)); moving.set(p.cs, m); world.add(m); } seen.add(p.cs); const u = m.userData, k = p.wide ? 1.68 : 1, x = p.x - O.x, y = p.y - O.y, d = Math.hypot(x, y), far = Math.max(1, d / 5200), up = p.h - this.elev;
        m.visible = !(p.own && inside); m.position.set(x, p.h - O.h - d * d / 12742000, -y); u.a.position.y = 3.9 * k; u.a.rotation.set((p.pitch || 0) * R, -p.hdg * R, -(p.bank || 0) * R); u.a.scale.setScalar(k * far); u.gear.visible = p.own ? sim.jet.gearPos > .3 : p.ph !== 'climb' || up < 90;
        u.lamp.visible = look !== 'day' || p.ph === 'final' || p.ph === 'roll' || p.ph === 'climb'; u.lamp.scale.setScalar(look === 'day' ? 5 : 11); u.red.visible = (t + p.cs.charCodeAt(4) * .13) % 1.1 < .13; u.sh.visible = look !== 'night' && up < 120; u.sh.position.y = .12 - up; u.sh.rotation.z = -p.hdg * R; u.sh.scale.setScalar(k); }
      for (const [k, m] of moving) if (!seen.has(k)) { world.remove(m); moving.delete(k); }
      const a = c.live.array, stop = !sim.planes.some(p => p.ph === 'line' && sim.dep.len - p.s > 150) && !(sim.me && sim.me.ph === 'hold' && sim.clear.line && !(sim.behind && !sim.passed(sim.behind))); for (let i = 0; i < 11; i++) a[i * 4 + 3] = stop ? 1 : 0;
      const ang = Math.atan2(O.h - this.elev, Math.hypot(O.x - c.papi[0], O.y - c.papi[1])) / R; [3.5, 3.17, 2.83, 2.5].forEach((v, i) => { const k = (11 + i) * 4, w = ang > v; a[k] = 1; a[k + 1] = w ? .97 : .06; a[k + 2] = w ? .9 : .03; a[k + 3] = 1; }); c.live.needsUpdate = true;
      if (sim.vehicle) { const v = sim.vehicle, q = sim.D.point(v.a, v.right); truck.position.set(q[0] - O.x, y0, -(q[1] - O.y)); truck.rotation.y = -(sim.D.hdg - 90) * R; truck.children[2].visible = t % .8 < .4; world.add(truck); } else world.remove(truck);
      // the tower follows whatever matters most
      if (sim.jet && !this.pick) this.focus = sim.me; else { const f = sim.planes.find(p => p.cs === this.pick); if (f && f.ph !== 'stand') this.focus = f; else { const w = p => ({ roll: 5, land: 4, lined: 2, line: 2 }[p.ph] || (p.ph === 'final' && p.a > -4000 && !this.calm ? 3 : p.ph === 'climb' && p.h < this.elev + 400 ? 2.5 : p.ph === 'hold' ? 1.5 : p.ph === 'exit' ? 1 : p.ph === 'taxi' ? .5 : 0)); const best = sim.planes.slice().sort((x, y) => w(y) - w(x))[0]; if (!this.focus || !sim.planes.includes(this.focus) || (t - (this.since || 0) > 9 && w(best) > w(this.focus))) { this.focus = best; this.since = t; } } }
    } };
})();
