using System;

namespace ClearanceCockpit
{
    /// Flight model and autopilot. Plain C#, no UnityEngine, a line-by-line mirror of web/flight-core.js.
    /// Metres, metres per second and radians inside; x is east, y is north, h is up.
    public sealed class FlightModel
    {
        public const double G = 9.80665, Kt = 0.514444, Ft = 0.3048, Rad = Math.PI / 180;
        const double Mass = 64000, Wing = 122, Cd0 = 0.022, K = 0.042, ClMax = 1.35, Thrust = 235000;
        public double X, Y, H, Psi, Gamma, Phi, Alpha = 0.03, Power = 0.6, V, Vs;
        public double SelHeading, SelLevel, SelSpeed, StickX, StickY;
        public bool Autopilot = true, Neural, Stall;
        double nt, nx, ny;

        public FlightModel(double x, double y, double fl, double heading, double cas)
        {
            X = x; Y = y; H = fl * 100 * Ft; Psi = heading * Rad; V = TasFromCas(cas * Kt, H);
            SelHeading = heading; SelLevel = fl; SelSpeed = cas;
        }
        public double Cas { get { return CasFromTas(V, H) / Kt; } }
        public double Mach { get { double p, r, a; Atmosphere(H, out p, out r, out a); return V / a; } }
        public double FlightLevel { get { return H / Ft / 100; } }
        public double Heading { get { return (Psi / Rad % 360 + 360) % 360; } }
        public static double Clamp(double v, double a, double b) { return Math.Max(a, Math.Min(b, v)); }
        public static double Wrap(double d) { return ((d + 540) % 360 + 360) % 360 - 180; }

        public static void Atmosphere(double h, out double p, out double rho, out double a)
        {
            double t = Math.Max(216.65, 288.15 - 0.0065 * h);
            p = 101325 * Math.Pow((288.15 - 0.0065 * Math.Min(h, 11000)) / 288.15, 5.25588);
            if (h > 11000) p *= Math.Exp(-G * (h - 11000) / (287.053 * 216.65));
            rho = p / (287.053 * t); a = Math.Sqrt(1.4 * 287.053 * t);
        }
        public static double TasFromCas(double cas, double h)
        {
            double p, rho, a; Atmosphere(h, out p, out rho, out a);
            double qc = 101325 * (Math.Pow(1 + 0.2 * Math.Pow(cas / 340.294, 2), 3.5) - 1);
            return a * Math.Sqrt(5 * (Math.Pow(qc / p + 1, 1 / 3.5) - 1));
        }
        public static double CasFromTas(double tas, double h)
        {
            double p, rho, a; Atmosphere(h, out p, out rho, out a);
            double qc = p * (Math.Pow(1 + 0.2 * Math.Pow(tas / a, 2), 3.5) - 1);
            return 340.294 * Math.Sqrt(5 * (Math.Pow(qc / 101325 + 1, 1 / 3.5) - 1));
        }
        /// Call at a fixed 60 Hz.
        public void Step(double dt)
        {
            double p, rho, a; Atmosphere(H, out p, out rho, out a);
            double q = 0.5 * rho * V * V, phiCmd, gammaCmd; bool ai = Autopilot && Neural && NeuralPilot.Weights != null;
            if (ai) { nt -= dt; if (nt <= 0) { nt += .05; NeuralPilot.Fly(this, out nx, out ny); } } else nt = 0;
            double sx = ai ? nx : StickX, sy = ai ? ny : StickY;
            if (Autopilot && !ai)
            {
                phiCmd = Clamp(Wrap(SelHeading - Heading) * 1.2, -25, 25) * Rad;
                double dh = SelLevel * 100 * Ft - H; gammaCmd = Math.Asin(Clamp(Clamp(dh * 0.09, -9.5, 9.5) / V, -0.2, 0.2));
            }
            else
            {
                phiCmd = Clamp(Phi + sx * 0.6, -60 * Rad, 60 * Rad); if (sx == 0 && Math.Abs(Phi) < 3 * Rad) phiCmd = 0;
                gammaCmd = Clamp(Gamma + sy * 0.06, -20 * Rad, 20 * Rad);
            }
            double rate = Autopilot && !ai ? 5 * Rad : 15 * Rad; Phi += Clamp((phiCmd - Phi) * 1.5, -rate, rate) * dt;
            double nzMax = Math.Min(2.5, q * Wing * ClMax / (Mass * G)), nz = (Math.Cos(Gamma) + V / G * (gammaCmd - Gamma) * 0.5) / Math.Cos(Phi);
            Stall = nz > nzMax && nzMax < 1.15; nz = Clamp(nz, -0.5, nzMax);
            double cl = nz * Mass * G / (q * Wing), drag = q * Wing * (Cd0 + K * cl * cl), tMax = Thrust * Math.Pow(rho / 1.225, 0.75);
            double vCmd = Math.Min(TasFromCas(SelSpeed * Kt, H), 0.80 * a);     // Mach limit
            double want = drag + Mass * (G * Math.Sin(Gamma) + Clamp((vCmd - V) * 0.12, -0.6, 0.6));
            Power += (Clamp(want / tMax, 0.04, 1) - Power) * Math.Min(1, dt / 1.8);
            V = Math.Max(60, V + ((Power * tMax - drag) / Mass - G * Math.Sin(Gamma)) * dt);
            Gamma += G / V * (nz * Math.Cos(Phi) - Math.Cos(Gamma)) * dt; Psi += G * nz * Math.Sin(Phi) / (V * Math.Cos(Gamma)) * dt;
            Alpha += ((cl - 0.25) / 5.5 - Alpha) * Math.Min(1, dt * 2);
            X += V * Math.Cos(Gamma) * Math.Sin(Psi) * dt; Y += V * Math.Cos(Gamma) * Math.Cos(Psi) * dt;
            Vs = V * Math.Sin(Gamma); H = Math.Max(0, H + Vs * dt);
        }
    }
}
