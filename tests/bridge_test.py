"""python tests/bridge_test.py    the live airspace follows the cockpit's clock (needs bridge/requirements.txt)"""
import pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "bridge"))
from bluebird_bridge import Airspace, STEP
air = Airspace("Test_Scenario_8_15Aircraft_Hard", "EZY1069", 900); s = air.start
post = lambda t: air.ownship(dict(x=s["x"], y=s["y"], fl=s["fl"], hdg=s["hdg"], t=t))
def run():
    n = 0
    while air.step(STEP):
        n += 1; assert n < 50, "the airspace ran ahead of the cockpit"
    return n
where = lambda: {a["cs"]: (a["x"], a["y"]) for a in air.state()["traffic"]}
assert run() == 0, "holds still before the cockpit connects"
post(0); assert run() == 0
post(1.9); assert run() == 0, "never ahead of the cockpit"
a = where(); post(10); assert run() == 5 and air.t == 10; b = where(); assert a != b, "traffic moves"
post(10); assert run() == 0 and where() == b, "a paused cockpit holds the traffic"
try: air.ownship(dict(x=0, y=0, fl=290, hdg=3)); raise SystemExit("a post without a clock was accepted")
except KeyError: pass
air.reset({}); assert air.t == 0 and run() == 0, "a new run starts from zero"
print("bridge follows the cockpit's clock")
