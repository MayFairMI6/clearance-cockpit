"""Record BlueBird traffic and controller phraseology for the browser prototype.
usage: python record_traffic.py ../web/traffic.js      (needs: pip install bluebird-dt==0.4.0)
"""
import json, math, sys, logging
logging.disable(logging.CRITICAL)
from bluebird_dt.core import Action
from bluebird_dt.simulator.simulator import Simulator
from bluebird_dt.utility.clearance import text_phraseology

SCENARIO, OWN, OTHER = "Test_Scenario_8_15Aircraft_Hard", "EZY1069", "EZY7554"
T0, LENGTH, STEP = 900, 420, 6
LAT0, LON0 = 51.0, -0.35
NM = 1852.0
def xy(lat, lon):
    return ((lon - LON0) * 60 * NM * math.cos(math.radians(LAT0)), (lat - LAT0) * 60 * NM)

# (time, callsign, kind, value, what the assistant hears)
L, H, S = "change_flight_level_to", "change_heading_to", "change_cas_to"
SETS = {
 "A": [(12,OWN,L,310,310),(57,OTHER,L,120,None),(102,OWN,H,30,30),(147,OWN,S,270,270),(192,OWN,L,320,330),(237,OWN,H,360,360)],
 "B": [(12,OWN,H,340,340),(57,OWN,S,300,300),(102,OTHER,L,80,None),(147,OWN,L,270,260),(192,OWN,H,20,20),(237,OWN,L,280,280)],
 "C": [(12,OWN,S,270,270),(57,OWN,L,310,310),(102,OWN,H,345,335),(147,OTHER,H,320,None),(192,OWN,S,290,290),(237,OWN,L,300,300)],
}
out = {"source": "bluebird-dt 0.4.0", "scenario": SCENARIO, "own": OWN, "t0": T0, "step": STEP, "sets": {}}
for name, script in SETS.items():
    sim = Simulator.from_category("Springfield", SCENARIO, save_log_to_file=False, save_csv=False, autosave_interval=None)
    env = sim.manager.environment
    for _ in range(T0 // STEP): sim.evolve(STEP)
    own = env.aircraft[OWN]
    x, y = xy(own.lat, own.lon)
    out["start"] = dict(x=round(x), y=round(y), fl=round(own.fl), hdg=round(own.heading % 360))
    if "sector" not in out:
        sec = next(iter(env.airspace.sectors.values()))
        out["fixes"] = {k: [round(v) for v in xy(p.lat, p.lon)] for k, p in env.airspace.fixes.places.items()}
        out["sector"] = []
        for v in sec.volumes:
            out["sector"].append([[round(q) for q in xy(p.lat, p.lon)] for p in v.area.boundary_vertices])
    tr, calls, todo = {}, [], list(script)
    for i in range(LENGTH // STEP + 6):
        t = i * STEP
        while todo and todo[0][0] <= t:
            tt, cs, kind, val, heard = todo.pop(0)
            a = Action(cs, kind, val, agent="controller")
            ph = text_phraseology(a, env)
            calls.append(dict(t=tt, cs=cs, kind={L:"level",H:"heading",S:"speed"}[kind], value=val, heard=heard, text=ph.clearance, readback=ph.pilot_response))
            sim.manager.receive_actions([a])
        for a in env.aircraft.values():
            if a.callsign == OWN: continue
            x, y = xy(a.lat, a.lon)
            r = tr.setdefault(a.callsign, {"i": i, "p": []})
            r["p"].append([round(x), round(y), round(a.fl, 1), round((a.heading or 0) % 360, 1)])
        sim.evolve(STEP)
    out["sets"][name] = dict(calls=calls, traffic=tr)
open(sys.argv[1], "w").write("window.TRAFFIC=" + json.dumps(out, separators=(",", ":")) + ";\n")
for n, s in out["sets"].items():
    print(n, len(s["traffic"]), *[f'{c["t"]} {c["text"]} | {c["readback"]}' for c in s["calls"]], sep="\n  ")
print(out["start"], len(out["sector"]), out["sector"])
