// Study flow: setup, radio, assistant, controls, results.
{
  const $ = id => document.getElementById(id), D = TRAFFIC, START = { ...D.start, cas: 285 }, LENGTH = { scripted: 285, reactive: 420 }, KEY = 'clearance-cockpit-v1';
  const LABEL = { supervise: 'AI pilot', off: 'No assistant', early: 'Early', late: 'Late' }, ROUTE = { A: ['NATOR', 'JIMMI', 'STEPP'], B: ['JIMMI', 'STEPP'], C: ['STEPP'] };
  const WHY = { plan: '', check: 'You were not doing what was cleared', repeat: 'Said again because nothing changed', conflict: 'To keep you clear of traffic', request: 'Answer to your request' };
  const show = (k, v) => k === 'heading' ? 'heading ' + Cockpit.h3(v) : k === 'level' ? 'FL' + v : v + ' kt';
  let results = [], participant = 1, mode = 'idle', own, trial = null, set = 'A', clock = 0, range = 80, voice = true, last = null, radioUntil = 0, control = 'scripted', pilot = 'you', aiDue = null, delays = { early: 3, late: 14 }, atc = null, chatter = [], second = 0, before = 285, orders = 0;
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) { results = s.results || []; participant = s.participant || 1; control = s.control || control; pilot = s.pilot || pilot; delays = s.delays || delays; } } catch (_) {}
  const save = () => { for (let i = 0; i <= results.length; i++) try { localStorage.setItem(KEY, JSON.stringify({ results, participant, control, pilot, delays })); return; } catch (_) { const o = results.find(x => x.trace); if (!o) return; delete o.trace; } };

  function traffic(t) { const k = t / D.step, out = []; for (const [cs, a] of Object.entries(D.sets[set].traffic)) { const j = k - a.i; if (j < 0) continue; const n = Math.min(Math.floor(j), a.p.length - 2); if (n < 0) continue; const f = j - n, p = a.p[n], q = a.p[n + 1]; out.push({ cs, x: p[0] + (q[0] - p[0]) * f, y: p[1] + (q[1] - p[1]) * f, h: (p[2] + (q[2] - p[2]) * Math.min(f, 1)) * 100 * Core.FT, hdg: p[3] + Core.wrap(q[3] - p[3]) * Math.min(f, 1), fl: p[2] + (q[2] - p[2]) * Math.min(f, 1), vx: (q[0] - p[0]) / D.step, vy: (q[1] - p[1]) / D.step, vfl: f < 1 ? (q[2] - p[2]) / D.step : 0 }); } return out; }
  const reset = () => { own = new Core.Aircraft(START); clock = second = orders = 0; before = START.cas; atc = null; paint(); };

  // radio
  const DIG = ['zero', 'one', 'two', 'tree', 'four', 'fife', 'six', 'seven', 'eight', 'niner'];
  const spoken = s => s.replace(/^EZY/, 'Easy ').replace(/\d/g, d => DIG[d] + ' ');
  function speak(s) { if (!voice || !window.speechSynthesis) return; try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(spoken(s)); u.rate = 1.12; u.lang = 'en-GB'; speechSynthesis.speak(u); } catch (_) {} }
  function radio(s) { $('rtext').textContent = s; $('radio').hidden = false; radioUntil = clock + 7; speak(s); }
  function startRun(p, run) {
    participant = p; save(); const pl = Core.plan(p, run); set = pl.set; reset();
    own.neural = pilot === 'ai'; aiDue = null; trace = [];
    const calls = D.sets[set].calls, live = control === 'reactive';
    trial = new Core.Trial(own, live ? [] : calls, pilot === 'ai' ? 'off' : pl.condition, START, delays); trial.ownCall = D.own; trial.meta = { participant: p, run, set, condition: pilot === 'ai' ? 'supervise' : pl.condition, control, pilot, delays: { ...delays } };
    if (live) { atc = new Controller(D.own, ROUTE[set].map(n => ({ x: D.fixes[n][0], y: D.fixes[n][1] })), set === 'A' ? 380 : 360, { heading: START.hdg, level: START.fl, speed: START.cas }); chatter = calls.filter(c => c.cs !== D.own); }
    trial.onCall = r => { radio(r.text); aiDue = pilot === 'ai' && r.mine ? { r, at: clock + 4 } : null; };
    trial.onAlert = r => { $('atext').textContent = `ATC cleared you to ${show(r.kind, r.heard)}. You have ${show(r.kind, own.sel[r.kind])} set.`; $('asst').hidden = false; };
    trial.onClear = () => { $('asst').hidden = true; };
    mode = 'run'; begin();
  }
  // once a second: where the aircraft is, what is dialled, what was cleared, and whether an alert is up
  let trace = [];
  function record(list) { let sep = 999; for (const a of list) if (Math.abs(a.fl - own.fl) < 9.5) sep = Math.min(sep, Math.hypot(a.x - own.x, a.y - own.y) / 1852); const r = trial.current, c = trial.cleared, s = own.sel;
    trace.push([Math.round(clock), Math.round(own.x), Math.round(own.y), +own.fl.toFixed(2), +own.heading.toFixed(1), Math.round(own.cas), Math.round(own.vs / .00508), +(own.phi / Core.R).toFixed(1), s.heading, s.level, s.speed, c.heading, c.level, c.speed, r && r.mine ? r.kind : '', trial.alert ? 1 : 0, own.ap ? 1 : 0, sep > 998 ? '' : +sep.toFixed(1)]); }
  const TRACE = 'time_s,east_m,north_m,flight_level,heading,speed_kt,vertical_fpm,bank_deg,set_heading,set_level,set_speed,cleared_heading,cleared_level,cleared_speed,open_call,alert_showing,autopilot_on,traffic_at_level_nm';
  const traceCsv = () => ['participant,run,controller,condition,pilot,' + TRACE, ...results.flatMap(x => (x.trace || []).map(q => [x.participant, x.run, x.control || 'scripted', x.condition, x.pilot || 'you', ...q].join(',')))].join('\n');
  // the assistant mishears one new clearance in five, at a place that depends on participant and run
  function radar(list) {
    const own1 = { x: own.x, y: own.y, fl: own.fl, hdg: own.heading, cas: own.cas, mach: own.mach, v: own.v, vfl: own.vs / Core.FT / 100, acc: own.cas - before }; before = own.cas;
    if (clock > LENGTH.reactive - 25) return;                  // no new call without time to act on it
    const o = atc.step(clock, own1, list, false);
    if (o) { const fresh = !['check', 'repeat'].includes(o.reason) && !o.text.includes('negative'), bad = fresh && ++orders % 5 === 2 + (trial.meta.participant + trial.meta.run) % 3; trial.hear({ t: Math.round(clock), cs: o.cs, kind: o.kind, value: o.value, heard: !bad ? o.value : o.kind === 'heading' ? (o.value + 10) % 360 : o.value + 10, text: o.text, reason: o.reason }); }
    else if (chatter[0] && clock >= chatter[0].t && clock - atc.lastCall >= 9) { atc.lastCall = clock; trial.hear({ ...chatter.shift(), t: Math.round(clock), reason: 'other' }); }
  }
  // the AI pilot sets what it heard, four seconds after each call. You supervise.
  function aiPilot() { if (!aiDue || clock < aiDue.at) return; const r = aiDue.r; aiDue = null; if (trial.current !== r || r.unable || r.inputs) return; own.sel[r.kind] = r.heard; r.aiSet = r.heard; paint(); }
  function begin() { view(false); $('outside').hidden = mode === 'run'; $('sheet').hidden = true; $('radio').hidden = $('asst').hidden = true; last = null; document.activeElement?.blur(); paint(); }
  function finish() {
    trial.close(); const t = trial; mode = 'idle'; trial = null; $('radio').hidden = $('asst').hidden = true;
    const rec = { ...t.meta, trace, minSep: isFinite(t.minSep) ? +t.minSep.toFixed(1) : null, rows: t.rows.map(r => ({ t: r.t, cs: r.cs, mine: r.mine, kind: r.kind, value: r.value, heard: r.heard, text: r.text, final: r.final, correct: r.correct, okAt: r.okAt == null ? null : +r.okAt.toFixed(1), alerted: r.alerted == null ? null : +r.alerted.toFixed(1), reply: r.reply, sayAgain: r.sayAgain, inputs: r.inputs, reason: r.reason || 'script', unable: r.unable, aiSet: r.aiSet ?? null, open: Math.round(r.open) })) };
    results = results.filter(q => !(q.participant === rec.participant && q.run === rec.run && kindOf(q) === kindOf(rec))).concat(rec); save(); debrief(rec);
  }

  // cards
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const kindOf = q => (q.control || 'scripted') + (q.pilot === 'ai' ? ' supervised' : ''), now = () => control + (pilot === 'ai' ? ' supervised' : ''), nextRun = p => [1, 2, 3].find(r => !results.some(q => q.participant === p && q.run === r && kindOf(q) === now())) || 1;
  function setup() {
    $('sheet').hidden = false; const n = results.length;
    $('card').innerHTML = `<h1>When should a cockpit assistant step in?</h1>
<p>You are flying ${D.own}, on autopilot at flight level 290. Set what the controller clears you to, and leave calls for other aircraft alone.</p>
<ul class="steps"><li><b>Set it</b>Use the plus and minus buttons, or keys A D for heading, W S for level, Q E for speed.</li><li><b>Missed it?</b>Radio text clears after 7 seconds. Press Say again, or the space bar.</li><li><b>Judge the assistant</b>It works from what it heard, and it can mishear. If so, press Assistant is wrong, or R.</li></ul>
<div class="row"><label for="participant">Participant number<input id="participant" type="number" min="1" max="999" value="${+participant}"></label><label for="run">Run<select id="run">${[1, 2, 3].map(r => `<option>${r}</option>`).join('')}</select></label><label for="control">Controller<select id="control"><option value="scripted">Scripted, 5 min</option><option value="reactive">Reactive, 7 min</option></select></label><label for="pilot">Who flies<select id="pilot"><option value="you">You, with the assistant</option><option value="ai">AI pilot, you supervise</option></select></label></div>
<p class="dim" id="what" style="margin:10px 0 14px"></p>
<div class="row"><button class="main" id="go">Start run</button><button id="free">Just fly</button>${n ? `<button id="see">Results (${n})</button>` : ''}</div>
<details><summary>Assistant timing</summary><div class="row"><label for="early">Early, seconds<input class="num" id="early" type="number" min="1" max="30" value="${+delays.early}"></label><label for="late">Late, seconds<input class="num" id="late" type="number" min="2" max="35" value="${+delays.late}"></label></div><p class="dim" id="who" style="margin:8px 0 0"></p></details>
<p class="dim" style="margin:8px 0 0">The ground is real: you start over the Channel south of Brighton and fly toward London. Traffic, the made-up Springfield sector and the radio wording were recorded from BlueBird (bluebird-dt 0.4.0, an open-source air traffic control simulator). Night lights: NASA Black Marble. City positions: GeoNames, CC BY 4.0. Results stay in this browser. For research and play, not for flight training.</p>`;
    const p = () => Core.clamp(Math.round(+$('participant').value) || 1, 1, 999), who = () => { $('who').textContent = `Participant ${p()} gets the three assistant timings in a set order, one per run.`; };
    const what = () => { $('what').textContent = (pilot === 'ai' ? 'The AI pilot listens to the radio, sets the dials and flies. It mishears now and then: catch it and set the right value yourself. ' : '') + (control === 'reactive' ? 'The controller follows your filed route to NATOR, JIMMI and STEPP, watches what you do, and steers you around traffic. You can say unable or ask for another level.' : 'Six fixed calls, the same for everyone. Use this when runs must be comparable.'); };
    $('pilot').value = pilot; $('pilot').onchange = () => { pilot = $('pilot').value; save(); what(); $('run').value = nextRun(p()); };
    $('control').value = control; what(); $('control').onchange = () => { control = $('control').value; save(); what(); $('run').value = nextRun(p()); };
    for (const k of ['early', 'late']) $(k).onchange = () => { delays.early = Core.clamp(Math.round(+$('early').value) || 3, 1, 30); delays.late = Core.clamp(Math.round(+$('late').value) || 14, delays.early + 1, 35); $('early').value = delays.early; $('late').value = delays.late; save(); };
    $('run').value = nextRun(p()); who(); $('participant').oninput = () => { $('run').value = nextRun(p()); who(); };
    $('go').onclick = () => startRun(p(), +$('run').value); $('free').onclick = () => { set = 'A'; reset(); mode = 'free'; begin(); }; if (n) $('see').onclick = () => debrief(results[results.length - 1]);
  }
  const med = a => { a = a.slice().sort((x, y) => x - y); return a.length ? (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 : null; };
  const isWrong = r => r.mine && r.heard !== r.value;
  function verdict(r) { if (r.unable) return 'You said unable'; if (!r.mine) return r.correct ? 'Left alone' : 'Changed a setting'; const v = show(r.kind, r.final); return v[0].toUpperCase() + v.slice(1) + (r.correct ? '' : ', not as cleared'); }
  function helper(r, cond) { if (!r.mine) return ''; if (cond === 'supervise') { if (r.aiSet == null) return r.inputs ? 'You set it first' : 'Did not act'; const o = r.aiSet !== r.value; return `Set ${show(r.kind, r.aiSet)}` + (o ? (r.correct ? ', misheard. You corrected it' : ', misheard. Not caught') : ''); } const m = isWrong(r) ? `Misheard as ${show(r.kind, r.heard)}. ` : ''; if (cond === 'off') return ''; if (r.alerted == null) return m + 'Stayed quiet'; return m + `Spoke at ${r.alerted.toFixed(0)} s, ` + ({ followed: 'followed', rejected: 'rejected', unable: 'you said unable', 'no reply': 'no reply' }[r.reply] || r.reply); }
  function debrief(rec) {
    $('sheet').hidden = false; const mine = rec.rows.filter(r => r.mine), ok = rec.rows.filter(r => r.correct).length, m = med(mine.filter(r => r.okAt != null).map(r => r.okAt));
    const by = (rec.pilot === 'ai' ? ['supervise'] : ['off', 'early', 'late']).map(c => { const q = results.filter(x => x.condition === c && kindOf(x) === kindOf(rec)), rr = q.flatMap(x => x.rows); return { c, n: q.length, m: med(rr.filter(r => r.mine && r.okAt != null).map(r => r.okAt)), err: rr.filter(r => !r.correct).length, all: rr.length }; }), mx = Math.max(1, ...by.map(b => b.m || 0)), dl = rec.delays || { early: 3, late: 14 };
    const bare = results.filter(x => x.condition === 'off').flatMap(x => x.rows).filter(r => r.mine && r.okAt != null).map(r => r.okAt).sort((a, b) => a - b), at = f => bare[Math.min(bare.length - 1, Math.floor(f * bare.length))].toFixed(1);
    $('card').innerHTML = `<h1>${ok === rec.rows.length ? 'Every call handled correctly' : `${ok} of ${rec.rows.length} calls handled correctly`}</h1><p class="dim">Participant ${rec.participant}, run ${rec.run}. ${rec.control === 'reactive' ? 'Reactive' : 'Scripted'} controller. ${rec.pilot === 'ai' ? 'The AI pilot flew and you supervised.' : ''}${rec.pilot === 'ai' ? '' : `Assistant: ${rec.condition === 'off' ? 'none' : `${rec.condition}, after ${dl[rec.condition]} s`}.`}</p>
<div class="nums"><div><b>${m == null ? '–' : m.toFixed(1) + ' s'}</b>median time to set</div><div><b>${rec.rows.reduce((a, r) => a + r.sayAgain, 0)}</b>say again requests</div><div><b>${rec.minSep == null ? 'None' : rec.minSep + ' nm'}</b>${rec.minSep == null ? 'traffic within 1,000 ft of your level' : 'closest traffic at your level'}</div></div>
<div class="scroll"><table class="stack"><thead><tr><th>Controller said</th><th>You ended with</th><th>Time</th><th>${rec.pilot === 'ai' ? 'AI pilot' : 'Assistant'}</th></tr></thead><tbody>${rec.rows.map(r => `<tr><td data-l="Call">${esc(r.text)}${WHY[r.reason] ? `<br><span class="dim">${WHY[r.reason]}</span>` : ''}</td><td data-l="Set" class="${r.correct ? '' : 'no'}">${esc(verdict(r))}</td><td data-l="Time">${r.mine && r.okAt != null ? r.okAt.toFixed(1) + ' s' : '–'}</td><td data-l="Assistant" class="${isWrong(r) ? 'as' : ''}">${esc(helper(r, rec.condition)) || '–'}</td></tr>`).join('')}</tbody></table></div>
<h2>Median time to set, all saved ${kindOf(rec)} runs</h2>${by.map(b => `<div class="bar"><span>${LABEL[b.c]}</span><span>${b.m ? `<i style="width:${b.m / mx * 100}%"></i>` : ''}</span><span>${b.n ? `${b.m == null ? '–' : b.m.toFixed(1) + ' s'}, ${b.err}/${b.all} wrong` : 'no runs yet'}</span></div>`).join('')}
${bare.length >= 5 ? `<p class="dim" style="margin-top:12px">Without the assistant, half of your ${bare.length} settings took ${at(.5)} s or less and nine in ten took ${at(.9)} s or less. An early alert should come before the first number and a late one after the second.</p>` : ''}
<div class="row" style="margin-top:20px"><button class="main" id="next">Next run</button><button id="copy">Copy all runs as CSV</button><button id="copyt">Copy flight trace</button><button id="wipe">Delete saved runs</button></div>
<textarea id="csv" hidden readonly rows="5" aria-label="CSV of all runs" style="width:100%;margin-top:10px;background:#141a1f;color:inherit;font:13px 'B612 Mono',monospace"></textarea>`;
    $('sheet').scrollTop = 0; $('next').onclick = () => { reset(); setup(); };
    for (const [id, make] of [['copy', csv], ['copyt', traceCsv]]) $(id).onclick = async () => { const s = make(); try { await navigator.clipboard.writeText(s); $(id).textContent = 'Copied'; } catch (_) { $('csv').hidden = false; $('csv').value = s; $('csv').select(); $(id).textContent = 'Select the text below to copy'; } };
    let sure = false; $('wipe').onclick = () => { if (!sure) { sure = true; $('wipe').textContent = `Really delete ${results.length} saved?`; return; } results = []; save(); reset(); setup(); };
  }
  function csv() { const h = ['participant', 'run', 'condition', 'clearance_set', 'call_time_s', 'callsign', 'for_participant', 'type', 'cleared', 'assistant_heard', 'final_setting', 'correct', 'time_to_set_s', 'alert_at_s', 'alert_response', 'say_again', 'inputs', 'min_sep_nm', 'controller', 'reason', 'said_unable', 'window_s', 'early_delay_s', 'late_delay_s', 'pilot', 'ai_set'];
    return [h, ...results.flatMap(x => x.rows.map(r => [x.participant, x.run, x.condition, x.set, r.t, r.cs, +r.mine, r.kind, r.value, r.mine ? r.heard : '', r.final, +r.correct, r.okAt ?? '', r.alerted ?? '', r.reply, r.sayAgain, r.inputs, x.minSep ?? '', x.control || 'scripted', r.reason || 'script', r.unable ? 1 : 0, r.open ?? '', x.delays?.early ?? 3, x.delays?.late ?? 14, x.pilot || 'you', r.aiSet ?? '']))].map(a => a.join(',')).join('\n'); }

  // controls
  function paint() { const s = own.sel; for (const k of document.querySelectorAll('.knob')) { const low = k.dataset.k === 'level' && s.level <= 60; k.querySelector('output').textContent = k.dataset.k === 'heading' ? Cockpit.h3(s.heading) : low ? s.level * 100 : s[k.dataset.k]; if (k.dataset.k === 'level') k.querySelector('span').textContent = low ? 'Altitude, ft' : 'Flight level'; } $('ap').textContent = own.ap ? 'Autopilot on' : 'Hand flying'; $('ap').setAttribute('aria-pressed', own.ap); $('neural').setAttribute('aria-pressed', !!own.neural); $('neural').hidden = mode === 'run'; $('end').textContent = mode === 'free' ? 'Finish' : 'End run'; $('again').hidden = mode === 'free'; for (const i of ['unable', 'up', 'down']) $(i).hidden = !(mode === 'run' && atc); $('end').disabled = mode === 'idle'; }
  function turn(k, d) { if (mode === 'idle') return; const st = k === 'level' ? 10 : 5, v = own.sel[k], n = (d > 0 ? Math.floor(v / st) + 1 : Math.ceil(v / st) - 1) * st; own.sel[k] = k === 'heading' ? (n + 360) % 360 : Core.clamp(n, k === 'level' ? (mode === 'free' ? 10 : 100) : mode === 'free' ? 190 : 240, k === 'level' ? 390 : 330); if (trial?.current) trial.current.inputs++; paint(); }
  const again = () => { if (mode !== 'run') return; const r = trial.current; if (r) { r.sayAgain++; radio(r.text); } };
  const reject = () => { if (trial?.alert) trial.endAlert('rejected'); };
  const autop = () => { if (mode === 'idle') return; own.ap = !own.ap; paint(); };
  for (const b of document.querySelectorAll('.knob button')) { let id = 0; const k = b.closest('.knob').dataset.k, d = +b.dataset.d, stop = () => { clearTimeout(id); id = 0; }; let held = false;
    b.addEventListener('pointerdown', () => { held = false; const rep = () => { held = true; turn(k, d); id = setTimeout(rep, 110); }; id = setTimeout(rep, 420); }); for (const e of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(e, stop); b.addEventListener('click', () => { if (!held) turn(k, d); held = false; }); b.addEventListener('contextmenu', e => e.preventDefault()); }
  const unable = () => { if (atc && trial?.current?.mine && atc.unable()) { trial.unable(); $('radio').hidden = true; } }, ask = d => { if (atc) atc.request(d); };
  $('unable').onclick = unable; $('up').onclick = () => ask(1); $('down').onclick = () => ask(-1);
  $('again').onclick = again; $('wrong').onclick = reject; $('ap').onclick = autop; $('neural').onclick = () => { own.neural = !own.neural; own.ap = true; paint(); };
  $('range').onclick = () => { range = range === 160 ? 40 : range * 2; $('range').textContent = `Map ${range} nm`; };
  let names = true, look = 'day', out = false;
  $('names').onclick = () => { names = !names; $('names').setAttribute('aria-pressed', names); };
  $('look').onclick = () => { look = { day: 'sunset', sunset: 'night', night: 'day' }[look]; Cockpit.setLook(look); $('look').textContent = look[0].toUpperCase() + look.slice(1); };
  const view = v => { out = v; Cockpit.setOutside(v); $('outside').textContent = v ? 'Cockpit view' : 'Outside view'; };
  $('outside').onclick = () => view(!out);
  $('voice').onclick = () => { voice = !voice; $('voice').textContent = voice ? 'Voice on' : 'Voice off'; $('voice').setAttribute('aria-pressed', voice); if (!voice) try { speechSynthesis.cancel(); } catch (_) {} };
  $('end').onclick = () => { if (mode === 'idle') return; mode = 'idle'; trial = null; $('radio').hidden = $('asst').hidden = true; try { speechSynthesis.cancel(); } catch (_) {} reset(); setup(); };
  const KEYS = { a: ['heading', -1], d: ['heading', 1], w: ['level', 1], s: ['level', -1], q: ['speed', -1], e: ['speed', 1] }, ARR = { ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', -1], ArrowDown: ['y', 1] };
  addEventListener('keydown', e => { if (mode === 'idle' || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase(); if (KEYS[k]) turn(...KEYS[k]); else if (ARR[e.key]) { e.preventDefault(); if (own.ap) { own.ap = false; paint(); } own.stick[ARR[e.key][0]] = ARR[e.key][1]; } else if (k === ' ' && !e.repeat) { e.preventDefault(); again(); } else if (k === 'r') reject(); else if (k === 'u' && !e.repeat) unable(); else if (k === 'p' && !e.repeat) autop(); });
  addEventListener('keyup', e => { if (ARR[e.key]) own.stick[ARR[e.key][0]] = 0; if (e.key === ' ' && mode !== 'idle') e.preventDefault(); }); addEventListener('blur', () => { own.stick.x = own.stick.y = 0; });
  document.addEventListener('visibilitychange', () => { last = null; });

  let acc = 0;
  function tick(now) {
    requestAnimationFrame(tick); if (last == null) last = now; acc += Math.min(.1, (now - last) / 1000); last = now; const dt = 1 / 60;
    while (acc >= dt) { acc -= dt; clock += dt; own.step(dt); if (mode === 'run') { trial.step(dt); aiPilot(); if (clock >= second) { second++; const q = traffic(clock); if (atc) radar(q); record(q); } if (clock >= LENGTH[control]) { finish(); break; } } else if (mode === 'idle' && clock > 400) reset(); }
    const list = traffic(clock); if (trial) trial.separation(list); if (!$('radio').hidden && clock > radioUntil) $('radio').hidden = true;
    $('msg').textContent = Cockpit.load.note ? Cockpit.load.note : mode === 'free' ? 'Arrow keys fly by hand. Drag to look around.' : mode === 'run' ? `${D.own}  ${Math.floor(clock / 60)}:${String(Math.floor(clock % 60)).padStart(2, '0')}` : 'Drag to look around';
    Cockpit.draw(own, list, D, range, false, names && $('sheet').hidden);
  }
  const boot = s => { if (s && s.results) { results = s.results; participant = s.participant || 1; control = s.control || control; pilot = s.pilot || pilot; delays = s.delays || delays; } reset(); setup(); requestAnimationFrame(tick); (document.fonts?.ready || Promise.resolve()).then(() => Cockpit.draw(own, traffic(clock), D, range, true)); document.fonts?.load?.('700 30px "B612 Mono"'); };
  const hot = window.claude?.hot; hot?.snapshot?.(() => ({ results, participant, control, pilot, delays })); hot?.ready ? hot.ready(boot) : boot(hot?.data);
  window.__sim = { get own() { return own; }, get trial() { return trial; }, get atc() { return atc; }, skip(s) { for (let i = 0; i < s * 60; i++) { clock += 1 / 60; own.step(1 / 60); if (mode === 'run') { trial.step(1 / 60); aiPilot(); if (clock >= second) { second++; const q = traffic(clock); if (atc) radar(q); record(q); } trial.separation(traffic(clock)); if (clock >= LENGTH[control]) return finish(); } } } };
}
