using System;
using System.Collections.Generic;

namespace ClearanceCockpit
{
    /// The four displays, drawn like the browser version (web/cockpit.js).
    public static class Displays
    {
        const uint W = 0xf4f4f0, C = 0x6fe0f2, Gr = 0x7dee8c, Y = 0xffd84f, Bg = 0x0b0f12, Tape = 0x3a444c, Grey = 0x8b979f, Red = 0xff7a66; const double R = FlightModel.Rad;
        public static string H3(double h) { int n = (int)Math.Floor(((h % 360) + 360) % 360 + .5) % 360; return (n == 0 ? 360 : n).ToString("000"); }
        static double Clamp(double v, double a, double b) { return FlightModel.Clamp(v, a, b); }
        static string I(double v) { return ((int)Math.Floor(v + .5)).ToString(); }

        public static void Flight(DisplayCanvas g, FlightModel o)
        {
            g.Clear(); g.Rect(0, 0, 640, 640, Bg); const double cx = 310, cy = 318, pd = 9.5; double pitch = (o.Gamma + o.Alpha) / R, y = pitch * pd;
            g.Clip(145, 90, 330, 440); g.Save(); g.Translate(cx, cy); g.Rotate(-o.Phi);
            g.Rect(-500, -900 + y, 1000, 900, 0x2f8fd0); g.Rect(-500, y, 1000, 900, 0x8a5a34); g.Line(W, 3, -500, y, 500, y);
            for (int p = -30; p <= 30; p += 5) if (p != 0) { double w = p % 10 != 0 ? 28 : 62, yy = y - p * pd; g.Line(W, 2.5, -w, yy, w, yy); if (p % 10 == 0) { g.Text(Math.Abs(p).ToString(), -w - 24, yy, 21, W); g.Text(Math.Abs(p).ToString(), w + 24, yy, 21, W); } }
            g.Restore(); g.Unclip(); g.Save(); g.Translate(cx, cy);
            foreach (int a in new[] { -45, -30, -20, -10, 0, 10, 20, 30, 45 }) { double s = Math.Sin(a * R), k = -Math.Cos(a * R), q = a % 30 != 0 ? 205 : 215; g.Line(W, 3, s * 195, k * 195, s * q, k * q); }
            g.Rotate(-o.Phi); g.Fill(Y, 0, -193, -11, -173, 11, -173); g.Restore();
            foreach (var st in new[] { new { c = 0u, w = 14.0 }, new { c = Y, w = 7.0 } }) { g.Line(st.c, st.w, 175, cy, 245, cy, 245, cy + 16); g.Line(st.c, st.w, 445, cy, 375, cy, 375, cy + 16); }
            g.Rect(cx - 6, cy - 6, 12, 12, Y);
            double cas = o.Cas, fl = o.FlightLevel; Scale(g, 20, 105, cas, 10, 2, 4.2, false, cy); Scale(g, 495, 100, fl, 1, 5, 17, true, cy);
            double by = Clamp(cy - (o.SelSpeed - cas) * 4.2, 90, 530), ay = Clamp(cy - (o.SelLevel - fl) * 17, 90, 530);
            g.Fill(C, 125, by, 145, by - 13, 145, by + 13); g.Line(C, 5, 482, ay - 20, 495, ay - 20, 495, ay - 7, 486, ay, 495, ay + 7, 495, ay + 20, 482, ay + 20);
            Box(g, 14, cy - 25, 104, 50); g.Text(I(cas), 66, cy + 2, 37, Gr); Box(g, 508, cy - 25, 100, 50); g.Text(((int)Math.Floor(fl + .5)).ToString("000"), 558, cy + 2, 37, Gr);
            g.Line(0x6b7780, 3, 620, 130, 620, 490); g.Line(Gr, 7, 620, cy, 620, cy - Clamp(o.Vs / .00508 / 14, -175, 175));
            g.Text(I(o.SelSpeed), 70, 62, 33, C); g.Text(o.SelLevel <= 60 ? I(o.SelLevel * 100) + " ft" : "FL" + I(o.SelLevel), 548, 62, 33, C);
            g.Text(o.Autopilot ? o.Neural ? "AI AUTOPILOT" : "AP" : "HAND FLYING", 310, 34, 27, o.Autopilot ? Gr : Y);
            g.Text(o.Stall ? "STALL" : o.Autopilot ? (Math.Abs(o.SelLevel - fl) > 1 ? o.SelLevel > fl ? "CLIMB" : "DESCENT" : "LEVEL") + "  HDG" : "", 310, 67, 23, o.Stall ? Red : W);
            g.Clip(145, 556, 330, 66); g.Rect(145, 556, 330, 66, Tape); double hd = o.Heading;
            for (double a = Math.Floor(hd / 5) * 5 - 30; a <= hd + 35; a += 5) { double x = cx + (a - hd) * 6; bool ten = ((a % 10) + 10) % 10 == 0; g.Line(W, 2, x, 556, x, ten ? 571 : 565); if (ten) g.Text(H3(a).Substring(0, 2), x, 592, 23, W); }
            double sx = cx + Clamp(FlightModel.Wrap(o.SelHeading - hd) * 6, -160, 160); g.Fill(C, sx, 578, sx - 11, 556, sx + 11, 556); g.Unclip(); g.Line(Y, 5, cx, 545, cx, 574);
        }
        static void Scale(DisplayCanvas g, double x, double w, double val, double step, int big, double k, bool right, double cy)
        {
            g.Clip((float)x, 90, (float)w, 440); g.Rect(x, 90, w, 440, Tape);
            for (double v = Math.Floor((val - 230 / k) / step) * step; v < val + 230 / k; v += step)
            {
                if (v < 0) continue; double yy = cy - (v - val) * k; bool b = (long)Math.Floor(v / step + .5) % big == 0; double l = b ? 14 : 8;
                if (right) g.Line(W, 2, x, yy, x + l, yy); else g.Line(W, 2, x + w - l, yy, x + w, yy); if (b) g.Text(I(v), right ? x + 20 : x + w - 20, yy, 25, W, right ? -1 : 1);
            }
            g.Unclip();
        }
        static void Box(DisplayCanvas g, double x, double y, double w, double h) { g.Rect(x - 1, y - 1, w + 2, h + 2, W); g.Rect(x + 1, y + 1, w - 2, h - 2, 0); }

        public static void Map(DisplayCanvas g, FlightModel o, List<Contact> list, IDictionary<string, double[]> fixes, List<double[]> sector, double range)
        {
            g.Clear(); g.Rect(0, 0, 640, 640, Bg); const double cx = 320, cy = 540, rad = 440; double k = rad / (range * 1852), sn = Math.Sin(o.Psi), cs = Math.Cos(o.Psi);
            Func<double, double, double[]> at = (x, y) => { double dx = x - o.X, dy = y - o.Y; return new[] { cx + (dx * cs - dy * sn) * k, cy - (dx * sn + dy * cs) * k }; };
            g.Clip(0, 84, 640, 556);
            foreach (var poly in sector) { var p = new List<double>(); for (int i = 0; i + 1 < poly.Length; i += 2) p.AddRange(at(poly[i], poly[i + 1])); g.FillAny(0x16303c, p); p.Add(p[0]); p.Add(p[1]); g.Line(0x7fa6b8, 2, p.ToArray()); }
            g.Arc(Grey, 2, cx, cy, rad / 2, -Math.PI, 0, true); g.Text(I(range / 2), cx - rad / 2 - 4, cy - 14, 20, W);
            foreach (var f in fixes) { var q = at(f.Value[0], f.Value[1]); if (Out(q)) continue; g.Line(0xa9d5a5, 2, q[0], q[1] - 7, q[0] + 7, q[1] + 5, q[0] - 7, q[1] + 5, q[0], q[1] - 7); g.Text(f.Key, q[0] + 11, q[1] + 11, 17, 0xa9d5a5, -1); }
            foreach (var a in list)
            {
                var q = at(a.X, a.Y); if (Out(q)) continue; int d = (int)Math.Floor(a.Fl - o.FlightLevel + .5); uint c = Math.Abs(d) < 10 ? Y : W;
                if (Math.Abs(d) < 10) g.Fill(c, q[0], q[1] - 10, q[0] + 10, q[1], q[0], q[1] + 10, q[0] - 10, q[1]); else g.Line(c, 3, q[0], q[1] - 10, q[0] + 10, q[1], q[0], q[1] + 10, q[0] - 10, q[1], q[0], q[1] - 10);
                g.Text(a.Cs, q[0] + 15, q[1] - 10, 18, W, -1); g.Text((d >= 0 ? "+" : "-") + Math.Abs(d).ToString("00"), q[0] + 15, q[1] + 10, 18, W, -1);
            }
            g.Unclip(); g.Arc(W, 3, cx, cy, rad, -Math.PI * .76, -Math.PI * .24);
            for (int a = -45; a <= 45; a++) { double h = Math.Floor(o.Heading + .5) + a; if (((h % 5) + 5) % 5 != 0) continue; double t = (h - o.Heading) * R, s = Math.Sin(t), c = -Math.Cos(t), l = h % 10 != 0 ? 8 : 15; g.Line(W, 2, cx + s * rad, cy + c * rad, cx + s * (rad - l), cy + c * (rad - l)); if (h % 30 == 0) g.Text(H3(h).Substring(0, 2), cx + s * (rad - 32), cy + c * (rad - 32), 23, W); }
            double z = FlightModel.Wrap(o.SelHeading - o.Heading) * R; g.Clip(0, 84, 640, 556); g.Dash(C, 3, 12, 8, cx, cy, cx + Math.Sin(z) * rad, cy - Math.Cos(z) * rad); g.Unclip();
            g.Line(Y, 5, cx, cy - 22, cx, cy + 22); g.Line(Y, 5, cx - 24, cy, cx + 24, cy); g.Line(Y, 5, cx - 10, cy + 18, cx + 10, cy + 18);
            g.Rect(0, 0, 640, 60, Bg); Box(g, cx - 48, 8, 96, 46); g.Text(H3(o.Heading), cx, 32, 34, Gr); g.Text("GS " + I(o.V / FlightModel.Kt), 16, 32, 26, W, -1); g.Text(I(range) + " nm", 624, 32, 26, W, 1);
        }
        static bool Out(double[] q) { return q[0] < 0 || q[0] > 640 || q[1] < 90 || q[1] > 630; }

        public static void Engines(DisplayCanvas g, FlightModel o)
        {
            g.Clear(); g.Rect(0, 0, 356, 640, Bg); double n1 = 22 + 78 * Math.Sqrt(Clamp(o.Power, 0, 1)), a0 = Math.PI * .85;
            for (int i = 0; i < 2; i++)
            {
                double x = 178, y = i == 0 ? 150 : 365, v = n1 + (i == 1 ? .3 : -.2), a = a0 + v / 110 * Math.PI * 1.25; g.Arc(Grey, 6, x, y, 92, a0, a0 + Math.PI * 1.25); g.Arc(Gr, 12, x, y, 80, a0, a);
                g.Line(W, 4, x, y, x + Math.Cos(a) * 92, y + Math.Sin(a) * 92); g.Rect(x - 8, y + 12, 118, 44, 0); g.Text(v.ToString("0.0"), x + 51, y + 36, 32, Gr); g.Text("N1 engine " + (i + 1), x, y - 116, 21, W);
            }
            g.Text("Mach", 30, 500, 25, W, -1); g.Text(o.Mach.ToString("0.00"), 326, 500, 31, Gr, 1); g.Text("ft/min", 30, 552, 25, W, -1); g.Text(I(Math.Floor(o.Vs / .00508 / 50 + .5) * 50), 326, 552, 31, Gr, 1); g.Text("Bank", 30, 604, 25, W, -1); g.Text(I(o.Phi / R) + "°", 326, 604, 31, Gr, 1);
        }
        public static void Selector(DisplayCanvas g, FlightModel o)
        {
            g.Clear(); g.Rect(0, 0, 1024, 90, 0x4a555d); bool low = o.SelLevel <= 60; Cell(g, "SPD", I(o.SelSpeed), 170); Cell(g, "HDG", H3(o.SelHeading), 500); Cell(g, low ? "FEET" : "LEVEL", I(low ? o.SelLevel * 100 : o.SelLevel), 815);
        }
        static void Cell(DisplayCanvas g, string n, string v, double x) { g.Text(n, x - 92, 46, 24, W); g.Rect(x - 48, 12, 128, 66, 0x07090a); g.Text(v, x + 16, 48, v.Length > 3 ? 46 : 54, 0xffcf7a); }
    }
}
