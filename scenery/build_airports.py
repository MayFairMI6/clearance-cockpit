"""Build Heathrow and Gatwick for the browser version: runways, taxi routes, stands, buildings and close-up imagery.
  python scenery/build_airports.py <folder with the map data> web

Map data (c) OpenStreetMap contributors, ODbL 1.0. The folder holds Overpass answers in JSON (out tags geom), one request each:
  EGLL-way  way["aeroway"](51.455,-0.505,51.490,-0.405)      EGKK-way  way["aeroway"](51.135,-0.225,51.170,-0.150)
  EGLL-rel, EGKK-rel    relation["aeroway"] and relation["building"] in the same boxes
  EGLL-node, EGKK-node  node["aeroway"] in the same boxes
  tall      way["building"]["height"~"^([6-9][0-9]|[1-3][0-9][0-9])"](51.44,-0.40,51.54,0.02)
Overpass is a shared free service: send one request, wait, and stop if it answers 429.
Runway ends, elevations and displaced thresholds: OurAirports, public domain.
"""
import heapq, json, math, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from build_scenery import KX, KY, LAT0, LON0, EOX, build, grade
import numpy as np
from PIL import Image
FT = .3048
P = lambda la, lo: ((lo - LON0) * KX, (la - LAT0) * KY)
# ends of each runway as (lat, lon, displaced threshold ft). Westerly operations. (cx, cy) is the middle of the close-up image.
AIRPORTS = {
  "EGLL": dict(name="Heathrow", elev=77, img=(4000, 52400), jpg="ground-heathrow.jpg",
    runways=[("27R", "09L", (51.477681, -.433227, 0), (51.47749, -.489439, 1007), 50), ("27L", "09R", (51.464957, -.434048, 0), (51.46478, -.486808, 1013), 50)],
    land="27L", depart="27R", hold="A3", join=(-8290, 52875), exits=(1500, 2500), side=1, stands=lambda x, y: 51950 < y < 52800 and x < -6200, tower=(-7560, 52330, 87)),
  "EGKK": dict(name="Gatwick", elev=196, img=(20000, 19000), jpg="ground-gatwick.jpg",
    runways=[("26L", "08R", (51.151493, -.165992, 1400), (51.145103, -.212345, 1288), 45), ("26R", "08L", (51.151825, -.176795, 1366), (51.146893, -.212599, 1053), 45)],
    land="26L", depart="26L", hold="M1", join=(12130, 16965), exits=(1300, 2300), side=1, stands=lambda x, y: y > 16900 and x < 12950, tower=None)}
src, out = sys.argv[1], sys.argv[2]
load = lambda n: json.load(open(f"{src}/{n}.json"))["elements"]
r1 = lambda q: [round(q[0], 1), round(q[1], 1)]
dist = math.dist
def thin(p, tol):                                          # Douglas-Peucker
    if len(p) < 3: return p
    (ax, ay), (bx, by) = p[0], p[-1]; L = math.hypot(bx - ax, by - ay)
    d = [abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / L if L > .01 else math.hypot(x - ax, y - ay) for x, y in p]
    i = max(range(len(p)), key=d.__getitem__)
    return [p[0], p[-1]] if d[i] < tol else thin(p[:i + 1], tol)[:-1] + thin(p[i:], tol)
def smooth(p, n=2):                                        # round the corners a little, so that aircraft do not turn on the spot
    for _ in range(n): p = [p[0]] + [q for a, b in zip(p, p[1:]) for q in ((a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25), (a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75))] + [p[-1]]
    return p
def metres(s):
    m = re.match(r"[\d.]+", s or ""); return float(m[0]) if m else None

def airport(code, A):
    ways, nodes, rels = load(code + "-way"), load(code + "-node"), load(code + "-rel")
    rw = {}
    for e in ways: e["nodes"] = [(g["lat"], g["lon"]) for g in e["geometry"]]      # ways that meet share a point exactly
    for a, b, ea, eb, w in A["runways"]:
        pa, pb = P(*ea[:2]), P(*eb[:2])
        for n, p, q, d in ((a, pa, pb, ea[2]), (b, pb, pa, eb[2])):
            L = dist(p, q); u = ((q[0] - p[0]) / L, (q[1] - p[1]) / L)
            rw[n] = dict(start=r1(p), thr=r1((p[0] + u[0] * d * FT, p[1] + u[1] * d * FT)), hdg=round(math.degrees(math.atan2(*u)) % 360, 2), len=round(L), width=w, other=b if n == a else a)
    # taxi network. An edge remembers its way, and a path may not turn sharply where ways meet
    pos, adj = {}, {}
    for e in ways:
        t = e["tags"]["aeroway"]
        if t not in ("taxiway", "taxilane", "parking_position", "runway") or "nodes" not in e: continue
        for n, g in zip(e["nodes"], e["geometry"]): pos[n] = P(g["lat"], g["lon"])
        for a, b in zip(e["nodes"], e["nodes"][1:]):
            adj.setdefault(a, []).append((b, t)); adj.setdefault(b, []).append((a, t))
    def route(starts, goal, allow=("taxiway", "taxilane"), heading=None, avoid=lambda p: False):
        """starts: nodes; goal(node, arriving direction) -> bool; shortest path with no turn over 65 degrees"""
        h, seen, k = [], {}, 0
        for s in starts: heapq.heappush(h, (0, k, s, heading, None)); k += 1
        while h:
            d, _, n, u, prev = heapq.heappop(h); key = (n, None if u is None else round(math.atan2(*u) * 8))
            if key in seen: continue
            seen[key] = prev; here = (key, prev)
            if goal(n, u):
                o = [n]
                while prev: o.append(prev[0][0]); prev = prev[1]
                return d, [pos[i] for i in o[::-1]]
            for m, t in adj.get(n, []):
                if t not in allow or avoid(pos[m]): continue
                L = dist(pos[n], pos[m])
                if L < .01: continue
                v = ((pos[m][0] - pos[n][0]) / L, (pos[m][1] - pos[n][1]) / L); c = 1 if u is None else u[0] * v[0] + u[1] * v[1]
                if c > (-.2 if t == "parking_position" else .42): heapq.heappush(h, (d + L + (1 - c) * 60, k, m, v, here)); k += 1
        return None
    def along(name, p):
        r = rw[name]; a = math.radians(r["hdg"]); u = (math.sin(a), math.cos(a)); q = (p[0] - r["thr"][0], p[1] - r["thr"][1])
        return q[0] * u[0] + q[1] * u[1], q[0] * u[1] - q[1] * u[0]         # distance down the runway, distance right of it
    near = lambda p, t=("taxiway", "taxilane"): min((n for n in adj if any(q[1] in t for q in adj[n])), key=lambda n: dist(pos[n], p))
    on = lambda name, n, w=2.5: abs(along(name, pos[n])[1]) < w and -900 < along(name, pos[n])[0] < rw[name]["len"]
    # departures: along the taxiway to the hold, then on to the runway
    D, dep = A["depart"], {}; hx = [P(e["lat"], e["lon"]) for e in nodes if e["tags"].get("aeroway") == "holding_position" and e["tags"].get("ref") == A["hold"]][0]
    hold = near(hx); clear = lambda p: any(abs(along(n, p)[1]) < 60 and -500 < along(n, p)[0] < rw[n]["len"] for n in (r[0] for r in A["runways"]))
    u = (math.sin(math.radians(rw[D]["hdg"])), math.cos(math.radians(rw[D]["hdg"])))
    a = route([near(A["join"])], lambda n, _: n == hold, avoid=clear); print(code, "to hold", a and round(a[0]))
    last = a[1][-2:]; L = dist(*last); b = route([hold], lambda n, v: on(D, n) and v and v[0] * u[0] + v[1] * u[1] > .55, heading=((last[1][0] - last[0][0]) / L, (last[1][1] - last[0][1]) / L)); print(code, "line up", b and round(b[0]), "at", b and along(D, b[1][-1]))
    q = b[1][-1]; end = along(D, q)[0] + 90; line = b[1] + [(rw[D]["thr"][0] + u[0] * end, rw[D]["thr"][1] + u[1] * end)]
    dep = dict(taxi=[r1(p) for p in thin(smooth(a[1]), .25)], line=[r1(p) for p in thin(smooth(line), .15)], hold=A["hold"])
    # stands: the end of each parking line furthest from the taxiway is the nose
    stands = []; deg = lambda n: sum(1 for _ in adj.get(n, []))
    for e in ways:
        if e["tags"]["aeroway"] != "parking_position" or len(e["nodes"]) < 2: continue
        g = [pos[n] for n in e["nodes"]]; first, lastn = deg(e["nodes"][0]), deg(e["nodes"][-1])
        if first < lastn: g = g[::-1]
        if sum(map(dist, g, g[1:])) < 25: continue
        nose, back = g[-1], g[-2]; h = math.degrees(math.atan2(nose[0] - back[0], nose[1] - back[1])) % 360
        s = (nose[0] - math.sin(math.radians(h)) * 20, nose[1] - math.cos(math.radians(h)) * 20)
        if all(dist(s, q[:2]) > 36 for q in stands): stands.append([round(s[0], 1), round(s[1], 1), round(h), e["nodes"][-1 if first >= lastn else 0]])
    # arrivals: off the runway through a fast exit, then to a stand
    N, arr = A["land"], []; lo, hi = A["exits"]; v = (math.sin(math.radians(rw[N]["hdg"])), math.cos(math.radians(rw[N]["hdg"])))
    ex = [n for n in adj if on(N, n) and lo < along(N, pos[n])[0] < hi]; goals = [s for s in stands if A["stands"](s[0], s[1])]
    others = [r[0] for r in A["runways"] if r[0] != N]
    keep = (lambda p: False) if code == "EGKK" else (lambda p: any(abs(along(n, p)[1]) < 100 for n in others))
    side = lambda p: along(N, p)[1] * A["side"] < -4                              # never off the wrong side
    exits = {}
    for n in ex:                                                             # which nodes lead off to the right side, forwards?
        for m, t in adj[n]:
            if t == "taxiway" and not on(N, m, .3) and along(N, pos[m])[1] > 0 and along(N, pos[m])[0] > along(N, pos[n])[0]: exits.setdefault(round(along(N, pos[n])[0] / 120), n)
    print(code, "exits", [round(along(N, pos[n])[0]) for n in exits.values()])
    import itertools
    for i, s in enumerate(goals):
        n = list(exits.values())[i % len(exits)]
        z = route([n], lambda k, _: k == s[3], ("taxiway", "taxilane", "parking_position"), v, lambda p: keep(p) or side(p))
        if z and z[0] < 6500: arr.append((z[0], n, s, z[1]))
    arr.sort(key=lambda z: z[0]); pick = []
    for z in arr:
        if all(dist(z[2][:2], q[2][:2]) > 90 for q in pick): pick.append(z)
        if len(pick) == 12: break
    print(code, "arrival routes", len(arr), "kept", [round(z[0]) for z in pick])
    A_ = []
    for _, n, s, p in pick:
        d = along(N, p[0])[0]; back = (p[0][0] - v[0] * 60, p[0][1] - v[1] * 60)
        A_.append(dict(at=round(d - 60), path=[r1(q) for q in thin(smooth([back] + p[:-1] + [tuple(s[:2])]), .25)]))
    used = {(z[2][0], z[2][1]) for z in pick}
    poly = lambda e: [P(q["lat"], q["lon"]) for q in e["geometry"]]
    tx = [dict(p=[r1(q) for q in thin(poly(e), .3)]) for e in ways if e["tags"]["aeroway"] in ("taxiway", "taxilane")]
    lead = [[r1(q) for q in thin(poly(e), .4)] for e in ways if e["tags"]["aeroway"] == "parking_position"]
    ap = [[r1(q) for q in thin(poly(e), .8)][:-1] for e in ways if e["tags"]["aeroway"] == "apron"]
    bl = []
    for e in ways:
        t = e["tags"]
        if t["aeroway"] in ("terminal", "hangar", "tower"):
            h = metres(t.get("height")) or {"terminal": 20, "hangar": 24, "tower": 40}[t["aeroway"]]
            if t.get("name", "")[-2:] in ("5B", "5C", "2B", " 6"): h = 18
            bl.append([t["aeroway"][0], h, [r1(q) for q in thin(poly(e), .8)][:-1]])
    for e in rels:
        t = e["tags"]; k = t.get("building")
        if not (t.get("aeroway") == "terminal" or k in ("yes", "hotel", "office", "warehouse", "parking")): continue
        outer = [m for m in e.get("members", []) if m.get("role") == "outer" and "geometry" in m]; pts = []
        chains = [poly(m) for m in outer]
        while chains:
            c = chains.pop(0); go = True
            while go and dist(c[0], c[-1]) > .5:
                go = False
                for j, d in enumerate(chains):
                    if dist(c[-1], d[0]) < .5: c += d[1:]; chains.pop(j); go = True; break
                    if dist(c[-1], d[-1]) < .5: c += d[::-1][1:]; chains.pop(j); go = True; break
            if len(c) > 3 and dist(c[0], c[-1]) < .5: bl.append(["t" if t.get("aeroway") == "terminal" else "b", metres(t.get("height")) or (20 if t.get("aeroway") == "terminal" else 14), [r1(q) for q in thin(c, .8)][:-1]])
    tower = A["tower"] or [(sum(q[0] for q in b[2]) / len(b[2]), sum(q[1] for q in b[2]) / len(b[2]), b[1]) for b in bl if b[0] == "t" and b[1] == 40][0]
    hp = []
    for e in nodes:
        t = e["tags"]
        if t.get("aeroway") == "holding_position" and t.get("holding_position:type") in ("runway", "ILS"):
            p = P(e["lat"], e["lon"]); n = near(p); m = adj[n][0][0]; hp.append(r1(p) + [round(math.degrees(math.atan2(pos[m][0] - pos[n][0], pos[m][1] - pos[n][1])) % 180)])
    return dict(code=code, name=A["name"], elev=A["elev"], runways=rw, land=N, depart=D, dep=dep, arr=A_, stands=[s[:3] for s in stands if (s[0], s[1]) not in used], taxi=tx, lead=lead, aprons=ap, buildings=bl, holds=hp,
        tower=[round(q, 1) for q in tower], image=dict(file=A["jpg"], cx=A["img"][0], cy=A["img"][1], w=32000, h=16000))
if __name__ == "__main__":
    data = {k: airport(k, A) for k, A in AIRPORTS.items()}; tall = []
    for e in load("tall"):
        h = metres(e["tags"]["height"])
        if h and h < 330: tall.append([round(h), [r1(q) for q in thin([P(g["lat"], g["lon"]) for g in e["geometry"]], 1.5)][:-1]])
    data["EGLL"]["tall"] = tall; data["EGKK"]["tall"] = []
    js = json.dumps(data, separators=(",", ":"))
    open(f"{out}/airports.js", "w").write("// Heathrow and Gatwick, built by scenery/build_airports.py. x east, y north, metres.\n// Map data (c) OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright). Runway ends: OurAirports, public domain.\nwindow.AIRPORTS=" + js + ";\n"); print("airports.js", len(js))
    if "--images" in sys.argv:
        for k, A in AIRPORTS.items():
            a = grade(build(EOX, 14, 16000, 4096, "s2", A["img"], .5)).astype(np.float32) / 255; a = np.where(a > .5, .5 + .24 * (1 - np.exp(-(a - .5) / .24)), a)      # concrete, not glare
            Image.fromarray((a * 255).astype(np.uint8)).save(f"{out}/{A['jpg']}", quality=80, optimize=True, progressive=True)
