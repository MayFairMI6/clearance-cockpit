using System;
using System.Collections.Generic;
using System.Linq;

namespace ClearanceCockpit
{
    public sealed class Contact { public string Cs; public double X, Y, Fl, Vx, Vy, Vfl; }
    public sealed class OwnState { public double X, Y, Fl, Hdg, Cas, Mach, V, Vfl, Acc; }
    public sealed class AtcOrder { public string Cs, Kind, Reason, Text; public double Value, Was; }

    /// Controller that reacts to radar. Mirrors web/controller.js: check compliance, then conflicts, requests and the route plan.
    public sealed class ReactiveController
    {
        sealed class Look { public double Worst = 99, When = double.PositiveInfinity; public Contact Who; }
        sealed class Ban { public string Kind; public double Value, Until; }
        const double Nm = 1852, Deg = Math.PI / 180, Fls = 9.5 / 30.48;
        readonly string call; readonly List<double[]> route; double exit, t, turn, side; double? prevHdg; public double LastCall = -26; AtcOrder last; int asked;
        readonly Dictionary<string, double> cleared, since; readonly Dictionary<string, int> stage; readonly Dictionary<string, double> ordered = new Dictionary<string, double>(); readonly List<Ban> bans = new List<Ban>();
        public ReactiveController(string call, IEnumerable<double[]> route, double exit, double heading, double level, double speed)
        {
            this.call = call; this.route = route.ToList(); this.exit = exit;
            cleared = new Dictionary<string, double> { { "heading", heading }, { "level", level }, { "speed", speed } };
            since = new Dictionary<string, double> { { "heading", -99 }, { "level", -99 }, { "speed", -99 } }; stage = new Dictionary<string, int> { { "heading", 0 }, { "level", 0 }, { "speed", 0 } };
        }
        static double Round(double v) { return Math.Floor(v + .5); }
        static double Wrap(double d) { return FlightModel.Wrap(d); }
        static double Clamp(double v, double a, double b) { return FlightModel.Clamp(v, a, b); }
        static string H3(double h) { int n = (int)((Round(h) % 360 + 360) % 360); return (n == 0 ? 360 : n).ToString("000"); }
        string Phrase(string cs, string kind, double v, double from)
        {
            return kind == "heading" ? cs + " fly heading " + H3(v) + " degrees" : kind == "speed" ? cs + " fly speed " + v + " knots" : cs + " " + (v > from ? "climb" : v < from ? "descend" : "maintain") + " flight level " + v;
        }
        Look Probe(OwnState o, List<Contact> list, double heading, double level)
        {
            double x = o.X, y = o.Y, fl = o.Fl, hdg = o.Hdg; const double dt = 6; var r = new Look();
            for (double s = 0; s <= 330; s += dt)
            {
                foreach (var a in list)
                {
                    if (Math.Abs(a.Fl + a.Vfl * Math.Min(s, 60) - fl) >= 9.5) continue;
                    double ex = a.X + a.Vx * s - x, ey = a.Y + a.Vy * s - y, d = Math.Sqrt(ex * ex + ey * ey) / Nm;
                    if (d < r.Worst) r.Worst = d; if (d < 7 && double.IsInfinity(r.When)) { r.When = s; r.Who = a; }
                }
                hdg += Clamp(Wrap(heading - hdg), -1.1 * dt, 1.1 * dt); fl += Clamp(level - fl, -Fls * dt, Fls * dt);
                x += o.V * Math.Sin(hdg * Deg) * dt; y += o.V * Math.Cos(hdg * Deg) * dt;
            }
            return r;
        }
        bool Banned(string kind, double v) { return bans.Any(b => b.Kind == kind && b.Value == v && t < b.Until); }
        AtcOrder Order(string kind, double value, string reason, double from, string text = null)
        {
            double was = cleared[kind]; if (kind == "level") side = Math.Abs(value - from) < 3 ? 0 : Math.Sign(value - from);
            cleared[kind] = value; LastCall = t; if (reason == "check" || reason == "repeat") stage[kind]++; else stage[kind] = 0;
            since[kind] = t; return last = new AtcOrder { Cs = call, Kind = kind, Value = value, Reason = reason, Was = was, Text = text ?? Phrase(call, kind, value, from) };
        }
        public bool Unable()
        {
            if (last == null || last.Reason == "unable") return false; bans.Add(new Ban { Kind = last.Kind, Value = last.Value, Until = t + 240 });
            cleared[last.Kind] = last.Was; stage[last.Kind] = 0; last.Reason = "unable"; LastCall = t - 22; return true;
        }
        public void Request(int dir) { asked = dir; LastCall = Math.Min(LastCall, t - 9); }
        List<string> Drift(OwnState o)
        {
            var r = new List<string>(); double dl = cleared["level"] - o.Fl, dh = Wrap(cleared["heading"] - o.Hdg), ds = cleared["speed"] - o.Cas;
            bool through = side != 0 && dl * side < -3;
            if ((t - since["level"] > 24 || through) && Math.Abs(dl) > 3 && !(o.Vfl * Math.Sign(dl) > .08)) r.Add("level");
            if (t - since["heading"] > 24 && Math.Abs(dh) > 8 && !(turn * Math.Sign(dh) > .3)) r.Add("heading");
            if (t - since["speed"] > 45 && Math.Abs(ds) > 9 && !(ds > 0 && o.Mach > .785) && !(o.Acc * Math.Sign(ds) > .05)) r.Add("speed");
            return r;
        }
        /// Call once a second. movable: may the controller move other BlueBird traffic?
        public AtcOrder Step(double time, OwnState o, List<Contact> list, bool movable)
        {
            t = time; turn = prevHdg == null ? 0 : Wrap(o.Hdg - prevHdg.Value); prevHdg = o.Hdg;
            while (route.Count > 1 && Dist(route[0], o) < 6 * Nm) route.RemoveAt(0);
            double quiet = t - LastCall, cH = cleared["heading"], cL = cleared["level"]; var off = Drift(o);
            var flown = off.Count > 0 ? Probe(o, list, off.Contains("heading") ? o.Hdg : cH, off.Contains("level") ? o.Fl : cL) : Probe(o, list, cH, cL);
            double lo; if (quiet >= 7 && off.Count > 0 && flown.When < 150 && movable && t - (ordered.TryGetValue(flown.Who.Cs, out lo) ? lo : -999) > 60)
            {
                var a = flown.Who; double up = Round(a.Fl / 10) * 10 + (a.Fl >= o.Fl ? 10 : -10); LastCall = t; ordered[a.Cs] = t;
                return new AtcOrder { Cs = a.Cs, Kind = "level", Value = up, Reason = "conflict", Was = a.Fl, Text = Phrase(a.Cs, "level", up, a.Fl) };
            }
            if (off.Count > 0 && quiet >= (stage[off[0]] > 2 ? 45 : stage[off[0]] > 0 ? 14 : 7))
            {
                string k = off[0]; double v = cleared[k];
                if (stage[k] == 0) return Order(k, v, "check", o.Fl, call + " confirm " + (k == "level" ? "flight level " + v : k == "heading" ? "heading " + H3(v) + " degrees" : "speed " + v + " knots"));
                return Order(k, v, "repeat", o.Fl, call + " I say again," + Phrase(call, k, v, o.Fl).Substring(call.Length));
            }
            var path = Probe(o, list, cH, cL);
            if (path.When < 270 && quiet >= (last != null && last.Reason == "conflict" ? 30 : path.When < 100 ? 8 : 18))
            {
                string bk = null; double bv = 0, bc = 0, at = Round(o.Fl / 10) * 10;
                Action<string, double, double> consider = (kind, v, cost) =>
                {
                    if (Banned(kind, v) || v == cleared[kind]) return; var p = Probe(o, list, kind == "heading" ? v : cH, kind == "level" ? v : cL);
                    if (p.When < 270) cost += 100 - p.Worst; if (bk == null || cost < bc) { bk = kind; bv = v; bc = cost; }
                };
                foreach (var l in new[] { at, at + 10, at - 10, at + 20, at - 20, cL - 10, cL + 10 }.Distinct()) if (l >= 200 && l <= 390) consider("level", l, Math.Abs(l - cL) / 10 + (Math.Abs(l - exit) > Math.Abs(cL - exit) ? .5 : 0));
                foreach (var d in new double[] { 15, -15, 25, -25, 40, -40 }) consider("heading", (Round((cH + d) / 5) * 5 + 360) % 360, Math.Abs(d) / 12);
                if (bk != null && bc < 100 - path.Worst + 5) return Order(bk, bv, "conflict", o.Fl);
            }
            if (asked != 0 && quiet >= 9)
            {
                double v = Clamp(cL + asked * 10, 200, 390); bool ok = v != cL && Probe(o, list, cH, v).When > 270;
                if (ok) { exit = asked < 0 ? v : Math.Max(exit, v); asked = 0; return Order("level", v, "request", o.Fl); }
                asked = 0; return Order("level", cL, "request", o.Fl, call + " negative, maintain flight level " + cL);
            }
            if (quiet >= 38)
            {
                var p = route[0]; bool near = Dist(p, o) < 14 * Nm; double want = (Round(Math.Atan2(p[0] - o.X, p[1] - o.Y) / Deg / 5) * 5 + 360) % 360;
                Func<double, double, bool> free = (h, l) => Probe(o, list, h, l).When > 270; string lk = last == null ? "speed" : last.Kind;
                foreach (var k in lk == "level" ? new[] { "heading", "speed", "level" } : lk == "heading" ? new[] { "level", "speed", "heading" } : new[] { "level", "heading", "speed" })
                {
                    if (k == "heading") { if (Math.Abs(Wrap(want - cH)) >= (near ? 20 : 5) && !Banned(k, want) && free(want, cL)) return Order(k, want, "plan", o.Fl); }
                    else if (k == "level") { foreach (var n in new double[] { 20, 10 }) { double d = Math.Sign(exit - cL), v = cL + d * Math.Min(n, Math.Abs(exit - cL)); if (d != 0 && !Banned(k, v) && Math.Abs(o.Fl - cL) < 3 && free(cH, v)) return Order(k, v, "plan", o.Fl); } }
                    else { double s = cleared["speed"], v = o.Fl > 325 ? (s > 250 ? 250 : 265) : s >= 285 ? 270 : 290; if (t - since["speed"] > 110 && !Banned(k, v)) return Order(k, v, "plan", o.Fl); }
                }
            }
            return null;
        }
        static double Dist(double[] p, OwnState o) { return Math.Sqrt((p[0] - o.X) * (p[0] - o.X) + (p[1] - o.Y) * (p[1] - o.Y)); }
    }
}
