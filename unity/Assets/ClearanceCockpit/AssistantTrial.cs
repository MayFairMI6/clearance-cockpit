using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace ClearanceCockpit
{
    public enum Timing { Off, Early, Late }
    public sealed class Call
    {
        public string Callsign, Kind, Text, Reply = "", Reason = "script";
        public double Time, Value, Heard, Final, Open; public double? SetAt, AlertedAt, AiSet; public double[] Before;
        public bool Mine, Correct, Already, SaidUnable; public int SayAgain, Inputs;
    }
    /// One study run. The assistant only knows what it heard, and speaks when the dialled value disagrees. Mirrors Trial in web/flight-core.js.
    public sealed class AssistantTrial
    {
        readonly FlightModel own; readonly string callsign; readonly Timing timing; readonly double delay;
        public readonly List<Call> Rows = new List<Call>(); public Call Current, Alert; public double Now, MinSeparationNm = double.PositiveInfinity;
        public AssistantTrial(FlightModel own, string callsign, Timing timing, double early = 3, double late = 14)
        { this.own = own; this.callsign = callsign; this.timing = timing; delay = timing == Timing.Early ? early : timing == Timing.Late ? late : double.PositiveInfinity; }
        public double Selected(string kind) { return kind == "heading" ? own.SelHeading : kind == "level" ? own.SelLevel : own.SelSpeed; }
        static bool Same(string kind, double a, double b) { return kind == "heading" ? Math.Abs(FlightModel.Wrap(a - b)) < 0.01 : Math.Abs(a - b) < 0.01; }
        double[] Settings() { return new[] { own.SelHeading, own.SelLevel, own.SelSpeed }; }
        public Call Hear(string cs, string kind, double value, double heard, string text, string reason = "script")
        {
            Close(); bool mine = cs == callsign;
            return Current = new Call { Callsign = cs, Kind = kind, Value = value, Heard = heard, Text = text, Reason = reason, Time = Now, Mine = mine, Before = Settings(), Already = mine && Same(kind, Selected(kind), value) };
        }
        public void Step(double dt)
        {
            Now += dt; var r = Current; if (r == null || !r.Mine) return; double el = Now - r.Time, v = Selected(r.Kind);
            if (Same(r.Kind, v, r.Value)) { if (r.SetAt == null && !r.Already) r.SetAt = el; } else { r.SetAt = null; r.Already = false; }
            if (r.AlertedAt == null && el >= delay && !r.SaidUnable && !Same(r.Kind, v, r.Heard)) { r.AlertedAt = el; Alert = r; }
            if (Alert == r && Same(r.Kind, v, r.Heard)) EndAlert("followed");
        }
        public void EndAlert(string reply) { if (Alert != null) { Alert.Reply = reply; Alert = null; } }
        public void Unable() { if (Current != null && Current.Mine) { Current.SaidUnable = true; EndAlert("unable"); } }
        public void Close()
        {
            var r = Current; if (r == null) return; if (Alert == r) EndAlert("no reply"); r.Final = Selected(r.Kind); r.Open = Now - r.Time; var s = Settings();
            r.Correct = r.Mine && !r.SaidUnable ? Same(r.Kind, r.Final, r.Value) : Same("heading", s[0], r.Before[0]) && Same("level", s[1], r.Before[1]) && Same("speed", s[2], r.Before[2]);
            Rows.Add(r); Current = null;
        }
        public void Separation(double x, double y, double fl) { if (Math.Abs(fl - own.FlightLevel) < 9.5) MinSeparationNm = Math.Min(MinSeparationNm, Math.Sqrt((x - own.X) * (x - own.X) + (y - own.Y) * (y - own.Y)) / 1852); }
        static readonly Timing[][] Orders = {
            new[]{Timing.Off,Timing.Early,Timing.Late}, new[]{Timing.Early,Timing.Late,Timing.Off}, new[]{Timing.Late,Timing.Off,Timing.Early},
            new[]{Timing.Off,Timing.Late,Timing.Early}, new[]{Timing.Late,Timing.Early,Timing.Off}, new[]{Timing.Early,Timing.Off,Timing.Late} };
        public static Timing TimingFor(int participant, int run) { return Orders[(participant - 1) % 6][run - 1]; }
        public static int SetFor(int participant, int run) { return ((participant - 1) / 6 + run - 1) % 3; }
        public static string N(double? v, int digits = 1) { return v == null || double.IsInfinity(v.Value) ? "" : Math.Round(v.Value, digits).ToString(CultureInfo.InvariantCulture); }
        public const string CsvHeader = "participant,run,condition,clearance_set,call_time_s,callsign,for_participant,type,cleared,assistant_heard,final_setting,correct,time_to_set_s,alert_at_s,alert_response,say_again,inputs,min_sep_nm,controller,reason,said_unable,window_s,early_delay_s,late_delay_s,pilot,ai_set";
        public IEnumerable<string> Csv(int participant, int run, bool reactive, bool aiPilot, double early, double late)
        {
            return Rows.Select(r => string.Join(",", new[] { participant.ToString(), run.ToString(), aiPilot ? "supervise" : timing.ToString().ToLowerInvariant(), "ABC"[SetFor(participant, run)].ToString(),
                N(r.Time), r.Callsign, r.Mine ? "1" : "0", r.Kind, N(r.Value), r.Mine ? N(r.Heard) : "", N(r.Final), r.Correct ? "1" : "0", N(r.SetAt), N(r.AlertedAt), r.Reply, r.SayAgain.ToString(), r.Inputs.ToString(), N(MinSeparationNm),
                reactive ? "reactive" : "scripted", r.Reason, r.SaidUnable ? "1" : "0", N(r.Open, 0), N(early), N(late), aiPilot ? "ai" : "you", N(r.AiSet) }));
        }
    }
}
