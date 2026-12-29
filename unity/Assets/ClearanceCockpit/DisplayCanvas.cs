using System;
using System.Collections.Generic;

namespace ClearanceCockpit
{
    public struct Glyph { public float MinX, MinY, MaxX, MaxY, Advance, U0, V0, U1, V1, U2, V2, U3, V3; }    // corners: bottom-left, bottom-right, top-right, top-left
    public interface IGlyphs { float Size { get; } bool Get(char c, out Glyph g); }
    public struct Vert { public float X, Y, U, V; public uint Rgb; }
    public struct Batch { public bool Text; public int Start; }

    /// A small vector canvas: shapes and text become triangles in display pixels, clipped to a rectangle. No UnityEngine, so it can be tested alone.
    public sealed class DisplayCanvas
    {
        public readonly List<Vert> Verts = new List<Vert>(); public readonly List<Batch> Batches = new List<Batch>();
        readonly IGlyphs font; float cx0, cy0, cx1, cy1; double a = 1, b, c, d = 1, e, f; readonly Stack<double[]> saved = new Stack<double[]>();
        public readonly float W, H;
        public DisplayCanvas(float w, float h, IGlyphs font) { W = w; H = h; this.font = font; Clear(); }
        public void Clear() { Verts.Clear(); Batches.Clear(); saved.Clear(); a = d = 1; b = c = e = f = 0; Unclip(); }
        public void Clip(float x, float y, float w, float h) { cx0 = x; cy0 = y; cx1 = x + w; cy1 = y + h; }
        public void Unclip() { cx0 = cy0 = 0; cx1 = W; cy1 = H; }
        public void Save() { saved.Push(new[] { a, b, c, d, e, f }); }
        public void Restore() { var m = saved.Pop(); a = m[0]; b = m[1]; c = m[2]; d = m[3]; e = m[4]; f = m[5]; }
        public void Translate(double x, double y) { e += a * x + c * y; f += b * x + d * y; }
        public void Rotate(double r) { double s = Math.Sin(r), k = Math.Cos(r), a1 = a, b1 = b; a = a1 * k + c * s; b = b1 * k + d * s; c = -a1 * s + c * k; d = -b1 * s + d * k; }

        readonly List<Vert> poly = new List<Vert>(), tmp = new List<Vert>();
        void Mode(bool text) { if (Batches.Count == 0 || Batches[Batches.Count - 1].Text != text) Batches.Add(new Batch { Text = text, Start = Verts.Count }); }
        Vert P(double x, double y, uint rgb, float u = 0, float v = 0) { return new Vert { X = (float)(a * x + c * y + e), Y = (float)(b * x + d * y + f), Rgb = rgb, U = u, V = v }; }
        static Vert Mix(Vert p, Vert q, float t) { return new Vert { X = p.X + (q.X - p.X) * t, Y = p.Y + (q.Y - p.Y) * t, U = p.U + (q.U - p.U) * t, V = p.V + (q.V - p.V) * t, Rgb = p.Rgb }; }
        void Emit(bool text)
        {
            for (int side = 0; side < 4 && poly.Count > 0; side++)
            {
                tmp.Clear();
                for (int i = 0; i < poly.Count; i++)
                {
                    Vert p = poly[i], q = poly[(i + 1) % poly.Count];
                    float dp = side == 0 ? p.X - cx0 : side == 1 ? cx1 - p.X : side == 2 ? p.Y - cy0 : cy1 - p.Y, dq = side == 0 ? q.X - cx0 : side == 1 ? cx1 - q.X : side == 2 ? q.Y - cy0 : cy1 - q.Y;
                    if (dp >= 0) tmp.Add(p); if ((dp >= 0) != (dq >= 0)) tmp.Add(Mix(p, q, dp / (dp - dq)));
                }
                poly.Clear(); poly.AddRange(tmp);
            }
            if (poly.Count < 3) return; Mode(text);
            for (int i = 1; i + 1 < poly.Count; i++) { Verts.Add(poly[0]); Verts.Add(poly[i]); Verts.Add(poly[i + 1]); }
        }
        public void Rect(double x, double y, double w, double h, uint rgb) { Fill(rgb, x, y, x + w, y, x + w, y + h, x, y + h); }
        /// Convex shape, as x, y pairs.
        public void Fill(uint rgb, params double[] p) { poly.Clear(); for (int i = 0; i < p.Length; i += 2) poly.Add(P(p[i], p[i + 1], rgb)); Emit(false); }
        /// Any simple polygon, by ear clipping.
        public void FillAny(uint rgb, IList<double> p)
        {
            int n = p.Count / 2; var id = new List<int>(); double area = 0; for (int i = 0; i < n; i++) { int j = (i + 1) % n; area += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]; }
            for (int i = 0; i < n; i++) id.Add(area > 0 ? i : n - 1 - i);
            for (int guard = 0; id.Count > 2 && guard < 500; guard++)
            {
                bool cut = false;
                for (int i = 0; i < id.Count && !cut; i++)
                {
                    int A = id[(i + id.Count - 1) % id.Count], B = id[i], C = id[(i + 1) % id.Count]; if (Cross(p, A, B, C) <= 0) continue; bool inside = false;
                    foreach (int k in id) if (k != A && k != B && k != C && Cross(p, A, B, k) >= 0 && Cross(p, B, C, k) >= 0 && Cross(p, C, A, k) >= 0) { inside = true; break; }
                    if (inside) continue; Fill(rgb, p[2 * A], p[2 * A + 1], p[2 * B], p[2 * B + 1], p[2 * C], p[2 * C + 1]); id.RemoveAt(i); cut = true;
                }
                if (!cut) break;
            }
        }
        static double Cross(IList<double> p, int a, int b, int c) { return (p[2 * b] - p[2 * a]) * (p[2 * c + 1] - p[2 * a + 1]) - (p[2 * b + 1] - p[2 * a + 1]) * (p[2 * c] - p[2 * a]); }
        public void Line(uint rgb, double w, params double[] p)
        {
            for (int i = 0; i + 3 < p.Length; i += 2)
            {
                double dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], l = Math.Sqrt(dx * dx + dy * dy); if (l < 1e-6) continue; dx *= w / 2 / l; dy *= w / 2 / l; double k = i > 0 ? 1 : 0, m = i + 5 < p.Length ? 1 : 0;
                double x0 = p[i] - dx * k, y0 = p[i + 1] - dy * k, x1 = p[i + 2] + dx * m, y1 = p[i + 3] + dy * m; Fill(rgb, x0 - dy, y0 + dx, x1 - dy, y1 + dx, x1 + dy, y1 - dx, x0 + dy, y0 - dx);
            }
        }
        public void Dash(uint rgb, double w, double on, double off, double x0, double y0, double x1, double y1)
        {
            double l = Math.Sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0)); for (double s = 0; s < l; s += on + off) { double t0 = s / l, t1 = Math.Min(1, (s + on) / l); Line(rgb, w, x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0, x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1); }
        }
        public void Arc(uint rgb, double w, double x, double y, double r, double from, double to, bool dashed = false)
        {
            int n = Math.Max(2, (int)Math.Ceiling(Math.Abs(to - from) * r / 9)); for (int i = 0; i < n; i++) { if (dashed && i % 2 == 1) continue; double p = from + (to - from) * i / n, q = from + (to - from) * (i + 1.08) / n; Line(rgb, w, x + Math.Cos(p) * r, y + Math.Sin(p) * r, x + Math.Cos(q) * r, y + Math.Sin(q) * r); }
        }
        /// align: -1 left, 0 centre, 1 right. y is the middle of the capitals.
        public void Text(string s, double x, double y, double px, uint rgb, int align = 0)
        {
            double k = px / font.Size, w = 0; Glyph g; foreach (char ch in s) if (font.Get(ch, out g)) w += g.Advance * k;
            double at = x - (align == 0 ? w / 2 : align > 0 ? w : 0), baseY = y + px * .34;
            foreach (char ch in s)
            {
                if (!font.Get(ch, out g)) continue; double x0 = at + g.MinX * k, x1 = at + g.MaxX * k, y0 = baseY - g.MinY * k, y1 = baseY - g.MaxY * k; at += g.Advance * k; if (g.MaxX <= g.MinX) continue;
                poly.Clear(); poly.Add(P(x0, y0, rgb, g.U0, g.V0)); poly.Add(P(x1, y0, rgb, g.U1, g.V1)); poly.Add(P(x1, y1, rgb, g.U2, g.V2)); poly.Add(P(x0, y1, rgb, g.U3, g.V3)); Emit(true);
            }
        }
    }
}
