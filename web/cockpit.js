// Rendering: outside world, cockpit interior and the three displays.
(function () {
  const { R, FT, KT, wrap, clamp } = Core, T = THREE, MONO = '"B612 Mono",monospace';
  const cv = document.getElementById('gl');
  const gl = new T.WebGLRenderer({ canvas: cv, antialias: true });
  gl.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); gl.autoClear = false; gl.outputEncoding = T.sRGBEncoding;
  const cam = new T.PerspectiveCamera(48, 1, 20, 500000), eye = new T.PerspectiveCamera(48, 1, 0.05, 20);
  const world = new T.Scene(), pit = new T.Scene();

  // sky, sun and stars. Three looks: day, sunset, night
  const V3 = (r, g, b) => new T.Vector3(r, g, b);
  const LOOK = {
    day: { sun: V3(.62, .42, -.66), haze: V3(.74, .82, .88), mid: V3(.40, .62, .84), top: V3(.08, .24, .52), glow: V3(1, .86, .62), lit: 1, lamp: 1, cloud: 0xffffff },
    sunset: { sun: V3(-.80, .055, -.60), haze: V3(.93, .66, .48), mid: V3(.55, .52, .66), top: V3(.10, .17, .38), glow: V3(1, .55, .25), lit: .5, lamp: .62, cloud: 0xf0b9a0 },
    night: { sun: V3(.3, .5, -.8), haze: V3(.040, .055, .095), mid: V3(.020, .032, .070), top: V3(.006, .010, .028), glow: V3(0, 0, 0), lit: .055, lamp: .13, cloud: 0x2a3040 } };
  const U = { sun: { value: V3(0, 1, 0) }, haze: { value: V3(0, 0, 0) }, mid: { value: V3(0, 0, 0) }, top: { value: V3(0, 0, 0) }, glow: { value: V3(0, 0, 0) }, lit: { value: 1 }, dark: { value: 0 } };
  const sky = new T.Mesh(new T.SphereGeometry(380000, 48, 32), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, depthTest: false, uniforms: U,
    vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;uniform vec3 sun,haze,mid,top,glow;void main(){vec3 n=normalize(d);float h=n.y+.052,s=max(dot(n,sun),0.);
      vec3 hz=mix(haze,haze*.86+vec3(.02,.05,.10),.35*(1.-s));vec3 c=mix(hz,mid,smoothstep(0.,.17,h));c=mix(c,top,smoothstep(.10,.80,h));
      float low=1.-smoothstep(0.,.45,h);c+=glow*(pow(s,6.)*.16*low+pow(s,48.)*.34+pow(s,2600.)*2.2);gl_FragColor=vec4(c,1.);}` }));
  sky.renderOrder = -10; world.add(sky);
  const stars = (() => { const n = 1500, a = new Float32Array(n * 3); let s = 5; const r = () => (s = s * 16807 % 2147483647) / 2147483647; for (let i = 0; i < n; i++) { const t = r() * 6.283, y = .02 + r() * .96, q = Math.sqrt(1 - y * y); a.set([Math.cos(t) * q * 36e4, y * 36e4, Math.sin(t) * q * 36e4], i * 3); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(a, 3)); const p = new T.Points(g, new T.PointsMaterial({ color: 0xdfe6ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: .8, depthWrite: false })); p.renderOrder = -9; p.frustumCulled = false; world.add(p); return p; })();
  // ground: real satellite imagery on a curved earth. near = 184 km at 45 m, far = 700 km at 230 m, lights = NASA Black Marble
  const blank = new T.DataTexture(new Uint8Array([70, 84, 62]), 1, 1, T.RGBFormat); blank.needsUpdate = true;
  const black = new T.DataTexture(new Uint8Array([0, 0, 0]), 1, 1, T.RGBFormat); black.needsUpdate = true;
  const gU = Object.assign({ off: { value: new T.Vector2() }, near: { value: blank }, far: { value: blank }, lamps: { value: black }, hasNear: { value: 0 }, alt: { value: 9000 }, fine: { value: blank }, hasFine: { value: 0 }, fineAt: { value: new T.Vector4(0, 0, 1, 1) } }, U);
  const ground = new T.Mesh(new T.PlaneGeometry(760000, 760000, 180, 180), new T.ShaderMaterial({ uniforms: gU,
    vertexShader: 'varying vec2 p;varying vec3 v;void main(){vec3 q=position;q.z-=dot(q.xy,q.xy)/12742000.;p=q.xy;vec4 w=modelMatrix*vec4(q,1.);v=w.xyz-cameraPosition;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: `precision highp float;varying vec2 p;varying vec3 v;uniform vec2 off;uniform sampler2D near,far,lamps,fine;uniform vec4 fineAt;uniform float hasNear,hasFine,lit,dark;uniform vec3 sun,haze,glow;
      float h(vec2 a){a=fract(a*vec2(.1031,.1030));a+=dot(a,a.yx+33.33);return fract((a.x+a.y)*a.x);}
      float n(vec2 a){vec2 i=floor(a),f=fract(a);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
      void main(){vec2 w=p+off,c=w-vec2(0.,55000.);float d=length(v);vec3 f=texture2D(far,c/700000.+.5).rgb;
        vec2 u=c/184000.+.5;float e=min(min(u.x,1.-u.x),min(u.y,1.-u.y));f=mix(f,texture2D(near,u).rgb,hasNear*smoothstep(0.,.025,e));
        if(hasFine>0.){vec2 q=(w-fineAt.xy)/fineAt.zw+.5;float k=min(min(q.x,1.-q.x),min(q.y,1.-q.y));f=mix(f,texture2D(fine,q).rgb,smoothstep(0.,.04,k));f*=1.+(.34*(n(w/9.)-.5)*exp(-d/1500.)+.30*(n(w/2.1)-.5)*exp(-d/260.)+.22*(n(w/37.)-.5)*exp(-d/7000.));}
        f*=.93+.14*n(w/260.)*exp(-d/45000.);
        float sea=smoothstep(.03,.10,f.b-f.r)*smoothstep(-.03,.03,f.b-f.g);
        vec3 t=normalize(v),r=reflect(t,vec3(0.,1.,0.));float g=max(dot(r,sun),0.);
        vec3 L=f*lit*mix(vec3(1.),vec3(1.16,.92,.74),clamp(1.-lit,0.,1.)*(1.-dark))+sea*glow*(pow(g,60.)*.30+pow(g,8.)*.07)*(.75+.5*n(w/900.));
        float lum=dot(f,vec3(.4,.4,.2));vec3 q=texture2D(lamps,c/700000.+.5).rgb;q=max(q-.12,0.);
        float fine=pow(n(w/170.),3.)*2.6+pow(n(w/70.+5.),4.)*2.2*exp(-d/60000.),grain=.10+fine*(.35+1.6*lum);if(hasFine>0.){float k=smoothstep(1500.,16000.,d);grain=mix(.03+pow(n(w/13.),7.)*1.5*(.2+2.*lum)*exp(-d/5000.)*smoothstep(250.,1600.,d),grain,k);}L+=dark*pow(q,vec3(1.6))*vec3(1.15,.86,.55)*grain;
        float a=1.-exp(-d/mix(125000.,210000.,dark));float s=max(dot(t,sun),0.);gl_FragColor=vec4(mix(L,haze+glow*pow(s,6.)*.13,a),1.);}` }));
  ground.rotation.x = -Math.PI / 2; ground.frustumCulled = false; ground.renderOrder = -5; world.add(ground);
  const load = { done: 0, note: 'Loading satellite scenery' };
  async function picture(file, key, then) {
    try {
      const r = await fetch(file); if (!r.ok) throw 0; const rd = r.body.getReader(), parts = [];
      for (;;) { const q = await rd.read(); if (q.done) break; parts.push(q.value); load.done += q.value.length; load.note = `Loading satellite scenery, ${(load.done / 1e6).toFixed(1)} MB`; }
      const url = URL.createObjectURL(new Blob(parts, { type: 'image/jpeg' })), im = new Image(); im.src = url; await im.decode();
      const t = new T.Texture(im); t.anisotropy = gl.capabilities.getMaxAnisotropy(); t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.format = T.RGBFormat; t.needsUpdate = true; gU[key].value = t; then && then(); URL.revokeObjectURL(url);
    } catch (_) { load.failed = true; }
  }
  (async () => { await picture('ground-far.jpg', 'far'); await picture('ground-near.jpg', 'near', () => gU.hasNear.value = 1); await picture('ground-night.jpg', 'lamps'); load.note = load.failed ? 'Some scenery did not load. Reload the page to try again.' : ''; })();
  // cumulus below
  const puff = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d'); let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 46; i++) { const x = 40 + rnd() * 176, r = 14 + rnd() * 26 * (1 - Math.abs(x - 128) / 130), y = 92 - rnd() * 46 * (1 - Math.abs(x - 128) / 120) - r * .3; const q = g.createRadialGradient(x, y - r * .3, 0, x, y, r); const l = Math.round(225 + (92 - y) * .45); q.addColorStop(0, `rgba(${Math.min(255, l + 8)},${Math.min(255, l + 5)},${Math.min(255, l + 2)},.55)`); q.addColorStop(1, `rgba(${l},${l},${l},0)`); g.fillStyle = q; g.fillRect(0, 0, 256, 128); }
    return new T.CanvasTexture(c); })();
  const clouds = []; { let s = 91; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 150; i++) { const bank = Math.floor(i / 5), bx = Math.sin(bank * 12.9) * .5 + .5, by = Math.sin(bank * 78.2) * .5 + .5;
      const m = new T.Sprite(new T.SpriteMaterial({ map: puff, transparent: true, depthWrite: false, opacity: .9 }));
      const w = 2200 + rnd() * 4200; m.scale.set(w, w * .42, 1); m.userData = { x: bx * 160000 + (rnd() - .5) * 14000, y: by * 160000 + (rnd() - .5) * 14000, h: 2300 + rnd() * 1500 }; world.add(m); clouds.push(m); } }
  const skyLamp = new T.HemisphereLight(0xcfe4f2, 0x7a7c60, .8), sunLamp = new T.DirectionalLight(0xfff0d6, 1); world.add(skyLamp, sunLamp);

  // traffic
  const trailTex = (() => { const c = document.createElement('canvas'); c.width = 8; c.height = 256; const g = c.getContext('2d'), q = g.createLinearGradient(0, 0, 0, 256); q.addColorStop(0, 'rgba(255,255,255,.9)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(2, 0, 4, 256); return new T.CanvasTexture(c); })();
  const spark = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), q = g.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, '#fff'); q.addColorStop(.25, 'rgba(255,240,215,.7)'); q.addColorStop(1, 'rgba(255,240,215,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); return new T.CanvasTexture(c); })();
  function jet() { const g = new T.Group(), w = new T.MeshLambertMaterial({ color: 0xf4f4f1 }), k = new T.MeshLambertMaterial({ color: 0xd65a31 });
    const b = new T.Mesh(new T.CylinderGeometry(2, 1.6, 34, 14), w); b.rotation.x = -Math.PI / 2; g.add(b);
    const n = new T.Mesh(new T.SphereGeometry(2, 14, 10), w); n.scale.z = 1.7; n.position.z = -17; g.add(n);
    const sh = (pts, y, mat, up) => { const s = new T.Shape(pts.map(p => new T.Vector2(p[0], p[1]))), m = new T.Mesh(new T.ExtrudeGeometry(s, { depth: .5, bevelEnabled: false }), mat); if (up) m.rotation.y = -Math.PI / 2; else m.rotation.x = Math.PI / 2; m.position.y = y; g.add(m); };
    sh([[-1, -4], [-18, 6], [-18, 8], [-1, 4], [1, 4], [18, 8], [18, 6], [1, -4]], -.6, w); sh([[0, 13], [-6, 17], [-6, 18.5], [0, 17], [6, 18.5], [6, 17]], 1, w); sh([[11, 1], [17, 8], [19, 8], [18, 1]], 0, k, 1);
    for (const x of [-6.2, 6.2]) { const e = new T.Mesh(new T.CylinderGeometry(1.15, .95, 4.6, 14), k); e.rotation.x = -Math.PI / 2; e.position.set(x, -1.9, -1.5); g.add(e); }
    const lamp = new T.Sprite(new T.SpriteMaterial({ map: spark, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); lamp.position.set(0, -2.2, 0); lamp.scale.set(26, 26, 1); g.add(lamp); g.userData.lamp = lamp;
    const t = new T.Mesh(new T.PlaneGeometry(26, 9000), new T.MeshBasicMaterial({ map: trailTex, transparent: true, depthWrite: false, side: T.DoubleSide })); t.rotation.x = -Math.PI / 2; t.position.z = 4520; t.rotation.z = Math.PI; t.scale.y = -1; g.add(t); g.userData.trail = t; return g; }
  const jets = new Map(), mine = jet(); mine.visible = false; mine.userData.trail.position.z += 40; mine.userData.trail.scale.x = .32; mine.userData.trail.material.opacity = .38; world.add(mine);
  let look = 'day', outside = false, tower = false, field = null, orbit = [.55, .22], pan = [0, 0], base = 48;

  // cockpit interior
  const std = (c, r = .8) => new T.MeshStandardMaterial({ color: c, roughness: r, metalness: .1 });
  const M = { shell: std(0x9ba7ad), dark: std(0x20262b, .95), panel: std(0x59666f), trim: std(0x323b42), knob: std(0x15191c, .45), metal: std(0xb9c0c3, .35) };
  const pitSky = new T.HemisphereLight(0xdceaf3, 0x3c4246, .75), pitSun = new T.DirectionalLight(0xffe7c4, 1.15); pitSun.position.set(2, 2.2, 1.2); pit.add(pitSky, pitSun);
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, to = pit) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); to.add(m); return m; };
  { // window frame with three panes
    const s = new T.Shape(); s.moveTo(-4, -1.2); s.lineTo(4, -1.2); s.lineTo(4, 2); s.lineTo(-4, 2);
    const pane = p => { const h = new T.Path(), r = .06, N = p.length; for (let i = 0; i < N; i++) { const a = p[(i + N - 1) % N], b = p[i], c = p[(i + 1) % N], q = (u, v) => { const l = Math.hypot(v[0] - u[0], v[1] - u[1]); return [u[0] + (v[0] - u[0]) * r / l, u[1] + (v[1] - u[1]) * r / l]; }; const e = q(b, a), f = q(b, c); i ? h.lineTo(...e) : h.moveTo(...e); h.quadraticCurveTo(b[0], b[1], ...f); } h.closePath(); s.holes.push(h); };
    pane([[-.03, -.5], [-.03, .36], [-.74, .3], [-.95, -.5]]); pane([[.03, -.5], [.95, -.5], [.74, .3], [.03, .36]]);
    pane([[-1.05, -.5], [-.83, .28], [-1.7, .12], [-1.95, -.5]]); pane([[1.05, -.5], [1.95, -.5], [1.7, .12], [.83, .28]]);
    const g = new T.ExtrudeGeometry(s, { depth: .07, bevelEnabled: true, bevelSize: .012, bevelThickness: .015, bevelSegments: 3, curveSegments: 8 });
    add(g, M.shell, 0, 0, -1.18);
  }
  { // glareshield: a rounded hood
    const s = new T.Shape(); s.moveTo(-1.5, -1.02); s.lineTo(-1.5, -.86); s.quadraticCurveTo(0, -.70, 1.5, -.86); s.lineTo(1.5, -1.02);
    const g = new T.ExtrudeGeometry(s, { depth: .02, bevelEnabled: true, bevelSize: .018, bevelThickness: .02, bevelSegments: 5, curveSegments: 40 }); add(g, M.dark, 0, -.215, 0, Math.PI / 2); }
  // panel
  const face = new T.Group(); face.position.set(0, -.475, -.86); face.rotation.x = -.30; pit.add(face);
  add(new T.BoxGeometry(3, .8, .04), M.panel, 0, -.15, -.03, 0, 0, 0, face);
  const scr = [];
  const screen = (w, h, x, y, px) => { const c = document.createElement('canvas'); c.width = px; c.height = Math.round(px * h / w); const t = new T.CanvasTexture(c); t.anisotropy = 8; t.encoding = T.sRGBEncoding; t.minFilter = T.LinearFilter; t.generateMipmaps = false;
    add(new T.BoxGeometry(w + .035, h + .035, .02), M.trim, x, y, 0, 0, 0, 0, face); const mt = new T.MeshBasicMaterial({ map: t }); scr.push(mt); add(new T.PlaneGeometry(w, h), mt, x, y, .0115, 0, 0, 0, face);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(new T.CylinderGeometry(.005, .005, .004, 10), M.metal, x + a * (w / 2 + .03), y + b * (h / 2 + .03), 0, Math.PI / 2, 0, 0, face);
    return { c, g: c.getContext('2d'), t }; };
  const pfd = screen(.35, .35, -.31, .005, 640), eng = screen(.2, .36, 0, .005, 356), nd = screen(.35, .35, .31, .005, 640);
  add(new T.BoxGeometry(8, .04, 5), M.dark, 0, -1.2, 0);
  // selector panel on the hood
  const mcp = new T.Group(); mcp.position.set(0, -.196, -.70); mcp.rotation.x = -.18; pit.add(mcp);
  add(new T.BoxGeometry(.78, .072, .05), M.trim, 0, 0, 0, 0, 0, 0, mcp);
  const mc = (() => { const c = document.createElement('canvas'); c.width = 1024; c.height = 90; const t = new T.CanvasTexture(c); t.anisotropy = 8; t.minFilter = T.LinearFilter; add(new T.PlaneGeometry(.76, .0668), new T.MeshBasicMaterial({ map: t }), 0, 0, .026, 0, 0, 0, mcp); return { c, g: c.getContext('2d'), t }; })();
  const dials = {}; [['speed', -.163], ['heading', .082], ['level', .316]].forEach(([k, x]) => { const d = dials[k] = new T.Group(); d.position.set(x, 0, .035); mcp.add(d); add(new T.CylinderGeometry(.021, .023, .026, 24), M.knob, 0, 0, 0, Math.PI / 2, 0, 0, d); add(new T.BoxGeometry(.003, .018, .002), M.metal, 0, .008, .0135, 0, 0, 0, d); });
  // pedestal and thrust levers, sidestick
  const ped = new T.Group(); ped.position.set(0, -.86, -.5); pit.add(ped); add(new T.BoxGeometry(.3, .2, .5), M.trim, 0, 0, 0, .25, 0, 0, ped);
  const lev = [-.045, .045].map(x => { const g = new T.Group(); g.position.set(x, .06, 0); ped.add(g); add(new T.BoxGeometry(.016, .15, .016), M.metal, 0, .07, 0, 0, 0, 0, g); add(new T.BoxGeometry(.06, .03, .035), M.knob, 0, .15, 0, 0, 0, 0, g); return g; });

  const box = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const txt = (g, s, x, y, px, c, al = 'center', wt = 400) => { g.font = `${wt} ${px}px ${MONO}`; g.textAlign = al; g.textBaseline = 'middle'; g.fillStyle = c; g.fillText(s, x, y); };
  const line = (g, c, w, ...p) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.stroke(); };
  const W = '#f4f4f0', C = '#6fe0f2', GR = '#7dee8c', MG = '#ff86ee', Y = '#ffd84f';
  const h3 = h => String(Math.round((h % 360 + 360) % 360) || 360).padStart(3, '0');

  // radio height, and how far off the landing beam you are: left and right below the horizon, up and down beside it
  function beam(g, o, cx, cy) {
    if (o.ra < 760) { box(g, cx - 42, cy + 112, 84, 34, '#0b0f12cc'); txt(g, Math.round(o.ra / FT / (o.ra > 30 ? 10 : 1)) * (o.ra > 30 ? 10 : 1), cx, cy + 130, 30, o.ra < 61 ? Y : GR, 'center', 700); }
    if (!o.rwy || o.vert === 'TAXI' || o.vert === 'TOGA' || o.vert === 'STOP') return; const d = o.dev, dot = (x, y) => { g.strokeStyle = W; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 5, 0, 7); g.stroke(); }, dia = (x, y) => { g.fillStyle = MG; g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x + 9, y); g.lineTo(x, y + 12); g.lineTo(x - 9, y); g.fill(); };
    for (const i of [-2, -1, 1, 2]) { dot(cx + i * 55, cy + 176); dot(cx + 152, cy + i * 48); } line(g, Y, 3, [cx, cy + 166], [cx, cy + 186]); line(g, Y, 3, [cx + 142, cy], [cx + 162, cy]);
    dia(cx + clamp(-d.loc / .8 * 55, -120, 120), cy + 176); if (d.dme > .05) dia(cx + 152, cy + clamp(d.gs / .35 * 48, -105, 105)); box(g, 150, cy + 186, 100, 26, '#0b0f12'); box(g, 402, cy + 186, 68, 26, '#0b0f12'); txt(g, d.dme.toFixed(1) + ' nm', 200, cy + 200, 21, MG); txt(g, o.rwy.name, 430, cy + 200, 21, MG); }
  function drawPFD(o) {
    const g = pfd.g; box(g, 0, 0, 640, 640, '#0b0f12');
    const cx = 310, cy = 318, pd = 9.5, pitch = o.gamma / R + o.alpha / R;
    g.save(); g.beginPath(); g.rect(145, 90, 330, 440); g.clip(); g.translate(cx, cy); g.rotate(-o.phi); const y = pitch * pd;
    box(g, -500, -900 + y, 1000, 900, '#2f8fd0'); box(g, -500, y, 1000, 900, '#8a5a34'); line(g, W, 3, [-500, y], [500, y]);
    for (let p = -30; p <= 30; p += 5) if (p) { const w = p % 10 ? 28 : 62, yy = y - p * pd; line(g, W, 2.5, [-w, yy], [w, yy]); if (p % 10 === 0) { txt(g, Math.abs(p), -w - 24, yy, 21, W); txt(g, Math.abs(p), w + 24, yy, 21, W); } }
    g.restore(); g.save(); g.translate(cx, cy);
    for (const a of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) { const s = Math.sin(a * R), k = -Math.cos(a * R); line(g, W, 3, [s * 195, k * 195], [s * (a % 30 ? 205 : 215), k * (a % 30 ? 205 : 215)]); }
    g.rotate(-o.phi); g.fillStyle = Y; g.beginPath(); g.moveTo(0, -193); g.lineTo(-11, -173); g.lineTo(11, -173); g.fill(); g.restore();
    line(g, '#000', 14, [175, cy], [245, cy], [245, cy + 16]); line(g, '#000', 14, [445, cy], [375, cy], [375, cy + 16]); line(g, Y, 7, [175, cy], [245, cy], [245, cy + 16]); line(g, Y, 7, [445, cy], [375, cy], [375, cy + 16]); box(g, cx - 6, cy - 6, 12, 12, Y);
    // tapes
    const tape = (x, w, val, step, big, scale, fmt, right) => { g.save(); g.beginPath(); g.rect(x, 90, w, 440); g.clip(); box(g, x, 90, w, 440, '#3a444c'); const a = Math.floor((val - 230 / scale) / step) * step;
      for (let v = a; v < val + 230 / scale; v += step) { if (v < 0) continue; const yy = cy - (v - val) * scale, b = Math.round(v / step) % big === 0; line(g, W, 2, right ? [x, yy] : [x + w, yy], right ? [x + (b ? 14 : 8), yy] : [x + w - (b ? 14 : 8), yy]); if (b) txt(g, fmt(v), right ? x + 20 : x + w - 20, yy, 25, W, right ? 'left' : 'right'); } g.restore(); };
    const cas = o.cas, fl = o.fl;
    tape(20, 105, cas, 10, 2, 4.2, v => v); o.low ? tape(495, 100, fl, 1, 5, 17, v => Math.round(v) * 100, true) : tape(495, 100, fl, 1, 5, 17, v => Math.round(v), true);
    const by = clamp(cy - (o.sel.speed - cas) * 4.2, 90, 530), ay = clamp(cy - (o.sel.level - fl) * 17, 112, 530);
    g.fillStyle = C; g.beginPath(); g.moveTo(125, by); g.lineTo(145, by - 13); g.lineTo(145, by + 13); g.fill(); line(g, C, 5, [482, ay - 20], [495, ay - 20], [495, ay - 7], [486, ay], [495, ay + 7], [495, ay + 20], [482, ay + 20]);
    box(g, 14, cy - 25, 104, 50, '#000'); g.strokeStyle = W; g.lineWidth = 2; g.strokeRect(14, cy - 25, 104, 50); txt(g, Math.round(cas), 66, cy + 2, 37, GR, 'center', 700);
    box(g, 508, cy - 25, 100, 50, '#000'); g.strokeRect(508, cy - 25, 100, 50); txt(g, o.low ? Math.round(o.h / FT / 10) * 10 : String(Math.round(fl)).padStart(3, '0'), 558, cy + 2, o.low ? 33 : 37, GR, 'center', 700);
    if (o.low) beam(g, o, cx, cy);
    line(g, '#6b7780', 3, [620, 130], [620, 490]); line(g, GR, 7, [620, cy], [620, cy - clamp(o.vs / .00508 / 14, -175, 175)]);
    txt(g, o.sel.speed, 70, 62, 33, C, 'center', 700); txt(g, o.sel.level <= 60 ? o.sel.level * 100 + ' ft' : 'FL' + o.sel.level, 548, 62, 33, C, 'center', 700);
    txt(g, o.ap ? (o.neural ? 'AI AUTOPILOT' : 'AP') : 'HAND FLYING', 310, 34, 27, o.ap ? GR : Y, 'center', 700); txt(g, o.stall ? 'STALL' : o.low ? ({ GS: 'GLIDE', FLARE: 'FLARE', TOGA: 'TAKE-OFF THRUST', ROLL: 'ROLLOUT', TAXI: 'TAXI', STOP: 'STOP' }[o.vert] || 'ALT') + (o.lat === 'LOC' ? '  BEAM' : o.ground ? '' : '  HDG') + (o.armed && o.vert === 'ALT' ? '  GLIDE ARMED' : '') : o.ap ? (Math.abs(o.sel.level - fl) > 1 ? (o.sel.level > fl ? 'CLIMB' : 'DESCENT') : 'LEVEL') + '  HDG' : '', 310, 67, 23, o.stall ? '#ff7a66' : W);
    // heading strip
    g.save(); g.beginPath(); g.rect(145, 556, 330, 66); g.clip(); box(g, 145, 556, 330, 66, '#3a444c'); const hd = o.heading;
    for (let a = Math.floor(hd / 5) * 5 - 30; a <= hd + 35; a += 5) { const x = cx + (a - hd) * 6; line(g, W, 2, [x, 556], [x, a % 10 ? 565 : 571]); if (a % 10 === 0) txt(g, h3(a).slice(0, 2), x, 592, 23, W); }
    const sx = cx + clamp(wrap(o.sel.heading - hd) * 6, -160, 160); g.fillStyle = C; g.beginPath(); g.moveTo(sx, 578); g.lineTo(sx - 11, 556); g.lineTo(sx + 11, 556); g.fill(); g.restore(); line(g, Y, 5, [cx, 545], [cx, 574]);
    pfd.t.needsUpdate = true;
  }
  function drawND(o, list, D, range) {
    const g = nd.g, cx = 320, cy = 540, rad = 440, k = rad / (range * 1852); box(g, 0, 0, 640, 640, '#0b0f12');
    const at = (x, y) => { const dx = x - o.x, dy = y - o.y, s = Math.sin(o.psi), c = Math.cos(o.psi); return [cx + (dx * c - dy * s) * k, cy - (dx * s + dy * c) * k]; };
    g.save(); g.beginPath(); g.rect(0, 84, 640, 556); g.clip();
    for (const poly of D.sector) { g.fillStyle = '#16303c'; g.strokeStyle = '#7fa6b8'; g.lineWidth = 2; g.beginPath(); poly.forEach((p, i) => { const q = at(p[0], p[1]); i ? g.lineTo(...q) : g.moveTo(...q); }); g.closePath(); g.fill(); g.stroke(); }
    g.strokeStyle = '#8b979f'; g.lineWidth = 2; g.setLineDash([9, 9]); g.beginPath(); g.arc(cx, cy, rad / 2, Math.PI, 0); g.stroke(); g.setLineDash([]); txt(g, range / 2, cx - rad / 2 - 4, cy - 14, 20, W);
    if (D.runways) { const near = range <= 5; if (near) { g.strokeStyle = '#6f7c86'; g.lineWidth = Math.max(1.5, 23 * k); g.lineJoin = 'round'; for (const t of D.taxi) { g.beginPath(); t.p.forEach((p, i) => { const q = at(p[0], p[1]); i ? g.lineTo(...q) : g.moveTo(...q); }); g.stroke(); } }
      for (const r of D.runways) { const a = at(...r.a), b = at(...r.b); line(g, W, Math.max(4, r.width * k), a, b); if (near) line(g, '#22282d', Math.max(2, r.width * k - 3), a, b); if (r.land && !near) { g.setLineDash([10, 8]); line(g, MG, 2, a, at(...r.far)); g.setLineDash([]); } txt(g, r.name, ...at(...r.tag), 19, W); } }
    for (const [n, p] of Object.entries(D.fixes)) { const q = at(p[0], p[1]); if (q[0] < 0 || q[0] > 640 || q[1] < 90 || q[1] > 630) continue; line(g, '#a9d5a5', 2, [q[0], q[1] - 7], [q[0] + 7, q[1] + 5], [q[0] - 7, q[1] + 5], [q[0], q[1] - 7]); txt(g, n, q[0] + 11, q[1] + 11, 17, '#a9d5a5', 'left'); }
    for (const a of list) { const q = at(a.x, a.y); if (q[0] < 0 || q[0] > 640 || q[1] < 90 || q[1] > 630) continue; const d = Math.round(a.h / FT / 100 - o.fl); if (o.low && a.h < o.elev + 5) { if (range > 5) continue; g.fillStyle = Y; g.beginPath(); g.arc(q[0], q[1], Math.max(4, 14 * k), 0, 7); g.fill(); continue; } g.save(); g.translate(...q); g.rotate(Math.PI / 4); g.strokeStyle = g.fillStyle = Math.abs(d) < 10 ? Y : W; g.lineWidth = 3; Math.abs(d) < 10 ? g.fillRect(-7, -7, 14, 14) : g.strokeRect(-7, -7, 14, 14); g.restore(); txt(g, a.cs, q[0] + 15, q[1] - 10, 18, W, 'left'); txt(g, (d >= 0 ? '+' : '−') + String(Math.abs(d)).padStart(2, '0'), q[0] + 15, q[1] + 10, 18, W, 'left'); }
    g.restore();
    g.save(); g.translate(cx, cy); g.strokeStyle = W; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, rad, -Math.PI * .76, -Math.PI * .24); g.stroke();
    for (let a = -45; a <= 45; a++) { const h = Math.round(o.heading) + a; if (h % 5) continue; const t = (h - o.heading) * R, s = Math.sin(t), c = -Math.cos(t); line(g, W, 2, [s * rad, c * rad], [s * (rad - (h % 10 ? 8 : 15)), c * (rad - (h % 10 ? 8 : 15))]); if (h % 30 === 0) txt(g, h3(h).slice(0, 2), s * (rad - 32), c * (rad - 32), 23, W); }
    const t = wrap(o.sel.heading - o.heading) * R; g.setLineDash([12, 8]); line(g, C, 3, [0, 0], [Math.sin(t) * rad, -Math.cos(t) * rad]); g.setLineDash([]);
    line(g, Y, 5, [0, -22], [0, 22]); line(g, Y, 5, [-24, 0], [24, 0]); line(g, Y, 5, [-10, 18], [10, 18]); g.restore();
    box(g, 0, 0, 640, 60, '#0b0f12'); box(g, cx - 48, 8, 96, 46, '#000'); g.strokeStyle = W; g.lineWidth = 2; g.strokeRect(cx - 48, 8, 96, 46); txt(g, h3(o.heading), cx, 32, 34, GR, 'center', 700);
    txt(g, 'GS ' + Math.round(o.v / KT), 16, 32, 26, W, 'left'); txt(g, range + ' nm', 624, 32, 26, W, 'right'); nd.t.needsUpdate = true;
  }
  function drawEng(o) {
    const g = eng.g; box(g, 0, 0, 356, 640, '#0b0f12'); const n1 = 22 + 78 * Math.sqrt(clamp(o.power, 0, 1));
    [[178, 150, '1'], [178, 365, '2']].forEach(([x, y, n], i) => { const v = n1 + (i ? .3 : -.2), a0 = Math.PI * .85, a = a0 + v / 110 * Math.PI * 1.25; g.lineWidth = 6; g.strokeStyle = '#8b979f'; g.beginPath(); g.arc(x, y, 92, a0, a0 + Math.PI * 1.25); g.stroke(); g.lineWidth = 12; g.strokeStyle = GR; g.beginPath(); g.arc(x, y, 80, a0, a); g.stroke(); line(g, W, 4, [x, y], [x + Math.cos(a) * 92, y + Math.sin(a) * 92]); box(g, x - 8, y + 12, 118, 44, '#000'); txt(g, v.toFixed(1), x + 51, y + 36, 32, GR, 'center', 700); txt(g, 'N1 engine ' + n, x, y - 116, 21, W); });
    txt(g, 'Mach', 30, 500, 25, W, 'left'); txt(g, (o.v / Core.atmos(o.h).a).toFixed(2), 326, 500, 31, GR, 'right', 700); txt(g, 'ft/min', 30, 552, 25, W, 'left'); txt(g, Math.round(o.vs / .00508 / 50) * 50, 326, 552, 31, GR, 'right', 700); txt(g, 'Bank', 30, 604, 25, W, 'left'); txt(g, Math.round(o.phi / R) + '°', 326, 604, 31, GR, 'right', 700); eng.t.needsUpdate = true;
  }
  function drawMCP(o) { const g = mc.g; box(g, 0, 0, 1024, 90, '#4a555d'); [['SPD', o.sel.speed, 170], ['HDG', h3(o.sel.heading), 500], [o.sel.level <= 60 ? 'FEET' : 'LEVEL', o.sel.level <= 60 ? o.sel.level * 100 : o.sel.level, 815]].forEach(([n, v, x]) => { txt(g, n, x - 92, 46, 24, W, 'center'); box(g, x - 48, 12, 128, 66, '#07090a'); txt(g, v, x + 16, 48, String(v).length > 3 ? 46 : 54, '#ffcf7a', 'center', 700); }); mc.t.needsUpdate = true; for (const k in dials) dials[k].rotation.z = -(k === 'heading' ? o.sel.heading / 5 : k === 'speed' ? o.sel.speed / 5 : o.sel.level / 10) * .4; }

  function setLook(name) {
    look = name; const L = LOOK[name], night = name === 'night'; for (const k of ['haze', 'mid', 'top', 'glow']) U[k].value.copy(L[k]); U.sun.value.copy(L.sun).normalize(); U.lit.value = L.lit; U.dark.value = night ? 1 : name === 'sunset' ? .12 : 0;
    stars.visible = night; skyLamp.intensity = .8 * L.lamp; sunLamp.intensity = L.lamp; sunLamp.position.copy(U.sun.value); sunLamp.color.set(name === 'sunset' ? 0xffb080 : 0xfff0d6); pitSky.intensity = .75 * L.lamp + (night ? .05 : 0); pitSun.intensity = 1.15 * L.lamp * (night ? .3 : 1); pitSun.color.set(name === 'sunset' ? 0xffb98a : 0xffe7c4); pitSun.position.set(name === 'sunset' ? -2 : 2, name === 'sunset' ? 1 : 2.2, 1.2);
    for (const c of clouds) c.material.color.set(L.cloud); scr.forEach(m => m.color.setScalar(night ? .8 : 1));
  }
  // place names: real positions, shown only where a window lets you see them
  const box0 = document.getElementById('places'), pool = [], tv = new T.Vector3(), tq = new T.Quaternion();
  const seenThrough = (x, y) => y > -.205 && y < .27 && ((x > .035 && x < .70) || (x < -.035 && x > -.70) || (x > .93 && x < 1.45 && y < .14) || (x < -.93 && x > -1.45 && y < .14));
  function places(o, on, inside, list) {
    const w = cv.clientWidth, h = cv.clientHeight, used = []; let n = 0; const all = field && !inside ? list.filter(a => a.ph !== 'stand').map(a => ({ n: a.cs, x: a.x, y: a.y, h: a.h + 14, air: 1 })).concat(tower ? [] : CITIES) : CITIES; if (on) for (const c of all) {
      const x = c.x - o.x, y = c.y - o.y, d = Math.hypot(x, y); if (c.air ? d > 14000 : d > (field ? c.p > 5e6 ? 60000 : 24000 : c.p > 5e6 ? 210000 : c.p > 2e5 ? 130000 : 85000) || (outside && d < 3000)) continue;
      tv.set(x, (c.air ? c.h : 150) - o.h - d * d / 12742000, -y); if (inside) { const q = tv.clone().applyQuaternion(tq.copy(qa).invert()); if (q.z > -1 || !seenThrough(q.x / -q.z + eye.position.x / 1.18, q.y / -q.z)) continue; }
      tv.project(cam); if (tv.z > 1 || Math.abs(tv.x) > .97 || Math.abs(tv.y) > .97) continue;
      const sx = (tv.x + 1) / 2 * w, sy = (1 - tv.y) / 2 * h, wd = c.n.length * 7.4 + 14; if (used.some(u => Math.abs(u[0] - sx) < (u[2] + wd) / 2 && Math.abs(u[1] - sy) < 34) || n >= 14 || sx + wd > w) continue; used.push([sx, sy, wd]);
      const e = pool[n] || (pool[n] = box0.appendChild(document.createElement('span'))); if (e.textContent !== c.n) e.textContent = c.n; e.className = c.a || c.air ? 'air' : c.p > 5e6 ? 'big' : ''; e.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px)`; e.hidden = false; n++; }
    for (; n < pool.length; n++) pool[n].hidden = true;
  }
  let yaw = 0, pit0 = 0, drag = null;
  cv.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; try { cv.setPointerCapture(e.pointerId); } catch (_) {} });
  cv.addEventListener('pointermove', e => { if (!drag) return; if (tower) { const k = cam.fov / 48 * .003; pan = [clamp(pan[0] + (e.clientX - drag[0]) * k, -1.6, 1.6), clamp(pan[1] + (e.clientY - drag[1]) * k, -.7, .7)]; drag = [e.clientX, e.clientY]; return; } if (outside) { orbit = [orbit[0] - (e.clientX - drag[0]) * .006, clamp(orbit[1] + (e.clientY - drag[1]) * .004, -.25, 1.35)]; drag = [e.clientX, e.clientY]; return; } yaw = clamp(yaw + (e.clientX - drag[0]) * .003, -1.1, 1.1); pit0 = clamp(pit0 + (e.clientY - drag[1]) * .003, -.6, .5); drag = [e.clientX, e.clientY]; });
  cv.addEventListener('pointerup', () => drag = null); cv.addEventListener('pointercancel', () => drag = null); cv.addEventListener('dblclick', () => { yaw = pit0 = 0; pan = [0, 0]; });
  function size() { const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return; gl.setSize(w, h, false); const a = w / h, f = clamp(2 * Math.atan(Math.tan(36 * R) / a) / R, 52, 84); base = f; for (const c of [cam, eye]) { c.aspect = a; c.fov = f; c.updateProjectionMatrix(); } }
  const sizer = new ResizeObserver(size); sizer.observe(cv); size();
  let frame = 0;
  const qa = new T.Quaternion(), qh = new T.Quaternion(), eul = new T.Euler();
  setLook('day');
  const lens = f => { if (Math.abs(cam.fov - f) > .01) { cam.fov = f; cam.updateProjectionMatrix(); } }, aimAt = new T.Vector3();
  window.Cockpit = { h3, load, setLook, setOutside(v) { outside = v; }, setTower(v) { tower = v; pan = [0, 0]; }, parts: { T, world, U, gU, gl, cam, spark, picture, get look() { return look; } },
    setField(f) { field = f; cam.near = f ? 1.5 : 20; cam.updateProjectionMatrix(); mine.visible = false; for (const [k, j] of jets) { world.remove(j); jets.delete(k); } }, draw(o, list, D, range, force, names) {
    frame++;
    if (force || frame % 3 === 0) drawPFD(o); if (force || frame % 6 === 1) drawND(o, list, D, range); if (force || frame % 12 === 2) drawEng(o); if (force || frame % 6 === 4) drawMCP(o);
    lev.forEach(l => l.rotation.x = .55 - o.power * 1.0);
    const dip = -Math.max(14.5, eye.fov * .275) * R; qh.setFromEuler(eul.set(dip + pit0, yaw, 0, 'YXZ'));
    face.position.x = mcp.position.x = ped.position.x = eye.position.x = field ? -.4 : 0; eye.quaternion.copy(qh); qa.setFromEuler(eul.set(o.gamma + o.alpha, -o.psi, -o.phi, 'YXZ')); cam.quaternion.copy(qa).multiply(qh); cam.position.set(0, 0, 0);
    const pitView = !outside && !tower, O = tower ? { x: field.ap.tower[0], y: field.ap.tower[1], h: field.elev + field.ap.tower[2] + 6 } : field ? { x: o.x, y: o.y, h: o.h + 4.4 } : o; if (!tower) lens(base);
    if (tower && field.focus) { const f = field.focus, x = f.x - O.x, y = f.y - O.y, h = f.h + 3 - O.h, d = Math.hypot(x, y, h); cam.lookAt(aimAt.set(x, h - (x * x + y * y) / 12742000, -y)); lens(clamp(2 * Math.atan((f.wide ? 110 : 75) / d / Math.min(1.2, cam.aspect)) / R, 3.5, 50)); cam.quaternion.multiply(tq.setFromEuler(eul.set(pan[1], pan[0], 0, 'YXZ'))); }
    mine.visible = outside && !field; if (outside) { mine.quaternion.copy(qa); const a = orbit[0] - o.psi, r = 92; cam.position.set(Math.sin(a) * Math.cos(orbit[1]) * r, Math.sin(orbit[1]) * r, Math.cos(a) * Math.cos(orbit[1]) * r); cam.lookAt(0, 0, 0); mine.userData.lamp.visible = look !== 'day'; mine.userData.trail.visible = o.h > 8200 && look !== 'night'; }
    sky.position.copy(cam.position); stars.position.copy(cam.position);
    ground.position.y = (field ? field.elev : 0) - O.h; gU.off.value.set(O.x, O.y);
    for (const c of clouds) { const u = c.userData, w = 160000, m = v => ((v % w) + w) % w - w / 2, x = m(u.x - O.x), y = m(u.y - O.y); c.position.set(x, u.h - O.h - (x * x + y * y) / 12742000, -y); c.material.opacity = (look === 'night' ? .35 : .92) * clamp((78000 - Math.hypot(x, y)) / 26000, 0, 1); }
    if (field) field.draw(O, pitView); const seen = new Set(); if (!field) for (const a of list) { let j = jets.get(a.cs); if (!j) { j = jet(); jets.set(a.cs, j); world.add(j); } seen.add(a.cs); const x = a.x - o.x, y = a.y - o.y, h = a.h - o.h, d = Math.hypot(x, y, h); j.visible = d < 140000; j.position.set(x, h, -y); j.rotation.y = -a.hdg * R; j.scale.setScalar(Math.max(1, d / 9000)); j.userData.trail.visible = a.h > 8200 && look !== 'night'; j.userData.lamp.visible = look !== 'day'; j.userData.trail.scale.y = -1 / Math.max(1, d / 9000); }
    for (const [k, j] of jets) if (!seen.has(k)) { world.remove(j); jets.delete(k); }
    gl.clear(); gl.render(world, cam); if (pitView) { gl.clearDepth(); gl.render(pit, eye); } places(O, names, pitView, list);
  } };
})();
