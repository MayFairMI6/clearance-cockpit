"""Live BlueBird airspace for the Unity cockpit. Local machine only.

  pip install bluebird-dt==0.4.0
  python bluebird_bridge.py [--scenario Test_Scenario_8_15Aircraft_Hard] [--own EZY1069] [--start 900]

  GET  /map        fixes and sector outline
  POST /reset      a fresh airspace for the next run; it holds still until the cockpit posts its position
  GET  /state      ownship start, traffic (metres east/north of the reference point), new radio calls
  POST /ownship    {"x":m,"y":m,"fl":290,"hdg":3,"t":12.5}   the cockpit's position and its clock, in seconds
  POST /clearance  {"cs":"EZY1069","kind":"level|heading|speed","value":310,"heard":310}

The cockpit's clock drives the airspace: BlueBird never runs ahead of the last time posted, so a slow or paused
cockpit holds the traffic too. BlueBird moves every other aircraft. The cockpit owns the ownship's position, and each clearance to it
goes out as a radio call only, so the pilot has to act on it. bluebird-dt is AGPL-3.0-or-later.
"""
import argparse, json, logging, math, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
logging.disable(logging.CRITICAL)
from bluebird_dt.core import Action
from bluebird_dt.simulator.simulator import Simulator
from bluebird_dt.utility.clearance import text_phraseology

LAT0, LON0, NM = 51.0, -0.35, 1852.0
STEP = 2  # seconds; the smallest step this BlueBird version accepts, so Unity interpolates between states
KX = 60 * NM * math.cos(math.radians(LAT0)); KY = 60 * NM
KINDS = {"level": "change_flight_level_to", "heading": "change_heading_to", "speed": "change_cas_to"}
LIMITS = {"level": (50, 450), "heading": (0, 360), "speed": (180, 350)}

class Airspace:
    def __init__(self, scenario, own, start):
        self.lock, self.args = threading.Lock(), (scenario, own, start); self.build()
    def build(self):
        scenario, own, start = self.args; self.own, self.pos, self.calls = own, None, []
        self.sim = Simulator.from_category("Springfield", scenario, save_log_to_file=False, save_csv=False, autosave_interval=None)
        for _ in range(int(start // 6)): self.sim.evolve(6)
        self.env = self.sim.manager.environment
        if own not in self.env.aircraft:
            raise SystemExit(f"{own} is not flying at {start} s. Choose from: {', '.join(self.env.aircraft)}")
        self.t, self.start = 0.0, self.row(self.env.aircraft[own])
    def reset(self, _):
        with self.lock: self.build()
        return dict(ok=True)
    def map(self):
        xy = lambda p: [round((p.lon - LON0) * KX), round((p.lat - LAT0) * KY)]
        return dict(fixes=[dict(n=k, x=xy(p)[0], y=xy(p)[1]) for k, p in self.env.airspace.fixes.places.items()],
                    sector=[dict(p=[q for v in vol.area.boundary_vertices for q in xy(v)]) for s in self.env.airspace.sectors.values() for vol in s.volumes])
    def row(self, a):
        return dict(cs=a.callsign, x=round((a.lon - LON0) * KX, 1), y=round((a.lat - LAT0) * KY, 1), fl=round(a.fl, 2), hdg=round((a.heading or 0) % 360, 2))
    def step(self, dt):
        with self.lock:
            if self.pos is None or self.t + dt > self.pos["t"]: return False
            self.sim.evolve(dt); self.t += dt; self.place(); return True
    def place(self):
        a = self.env.aircraft.get(self.own)
        if a and self.pos:
            a.lon, a.lat = self.pos["x"] / KX + LON0, self.pos["y"] / KY + LAT0
            a.fl, a.heading = self.pos["fl"], self.pos["hdg"] % 360
    def state(self):
        with self.lock:
            return dict(t=round(self.t, 2), own=self.own, start=self.start, calls=list(self.calls),
                        traffic=[self.row(a) for c, a in self.env.aircraft.items() if c != self.own])
    def ownship(self, d):
        p = {k: float(d[k]) for k in ("x", "y", "fl", "hdg", "t")}
        if not all(map(math.isfinite, p.values())): raise ValueError("position must be finite numbers")
        with self.lock: self.pos = p; self.place()
        return dict(ok=True)
    def clearance(self, d):
        kind, val = d["kind"], int(d["value"]); lo, hi = LIMITS[kind]
        if not lo <= val <= hi: raise ValueError(f"{kind} must be {lo} to {hi}")
        with self.lock:
            if d["cs"] not in self.env.aircraft: raise ValueError("unknown callsign")
            act = Action(d["cs"], KINDS[kind], val, agent="controller"); text = str(d.get("say") or "")[:160] or text_phraseology(act, self.env).clearance
            if d["cs"] != self.own: self.sim.manager.receive_actions([act])
            call = dict(id=len(self.calls) + 1, t=round(self.t, 2), cs=d["cs"], kind=kind, value=val, heard=int(d.get("heard", val)), text=text, reason=str(d.get("reason") or "script")[:20])
            self.calls.append(call)
        return call

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--scenario", default="Test_Scenario_8_15Aircraft_Hard"); ap.add_argument("--own", default="EZY1069")
    ap.add_argument("--start", type=float, default=900); ap.add_argument("--port", type=int, default=8765); a = ap.parse_args()
    air = Airspace(a.scenario, a.own, a.start)
    class Handler(BaseHTTPRequestHandler):
        def send(self, code, obj):
            b = json.dumps(obj).encode(); self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
        def do_GET(self):
            fn = {"/state": air.state, "/map": air.map}.get(self.path); self.send(200, fn()) if fn else self.send(404, dict(error="not found"))
        def do_POST(self):
            fn = {"/ownship": air.ownship, "/clearance": air.clearance, "/reset": air.reset}.get(self.path)
            if not fn: return self.send(404, dict(error="not found"))
            try: self.send(200, fn(json.loads(self.rfile.read(min(int(self.headers.get("Content-Length", 0)), 10000)))))
            except (KeyError, ValueError, TypeError) as e: self.send(400, dict(error=str(e)))
        def log_message(self, *_): pass
    threading.Thread(target=ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever, daemon=True).start()
    print(f"BlueBird airspace on http://127.0.0.1:{a.port}/state, {len(air.env.aircraft)} aircraft. It starts when the cockpit connects. Ctrl+C stops it.", flush=True)
    try:
        while True:
            if not air.step(STEP): time.sleep(.02)      # holding still until the cockpit's clock moves on
    except KeyboardInterrupt: pass
if __name__ == "__main__": main()
