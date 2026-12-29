using System;
namespace ClearanceCockpit
{
    /// Two-layer network that moves the stick 20 times a second. Weights come from autopilot/train.js.
    public static class NeuralPilot
    {
        const int In = 7, Hidden = 12;
        public static double[] Weights;            // loaded from StreamingAssets/ClearanceCockpit/neural-pilot.json
        static readonly double[] x = new double[In], h = new double[Hidden];
        public static void Fly(FlightModel o, out double sx, out double sy)
        {
            var w = Weights; double dl = o.SelLevel - o.FlightLevel;
            x[0] = FlightModel.Clamp(FlightModel.Wrap(o.SelHeading - o.Heading) / 40, -1, 1); x[1] = o.Phi / (30 * FlightModel.Rad);
            x[2] = FlightModel.Clamp(dl / 8, -1, 1); x[3] = FlightModel.Clamp(dl / 1.2, -1, 1); x[4] = o.Vs / 10; x[5] = o.Gamma / (4 * FlightModel.Rad); x[6] = (o.Cas - o.SelSpeed) / 30;
            int k = 0; for (int j = 0; j < Hidden; j++) { double s = w[In * Hidden + j]; for (int i = 0; i < In; i++) s += w[k++] * x[i]; h[j] = Math.Tanh(s); }
            k = In * Hidden + Hidden; double a = w[w.Length - 2], b = w[w.Length - 1];
            for (int i = 0; i < Hidden; i++) a += w[k++] * h[i]; for (int i = 0; i < Hidden; i++) b += w[k++] * h[i];
            sx = Math.Tanh(a); sy = Math.Tanh(b);
        }
    }
}
