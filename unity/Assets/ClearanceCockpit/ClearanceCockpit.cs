using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;

namespace ClearanceCockpit
{
    /// Add to an empty GameObject in an empty scene and press Play with bluebird_bridge.py running.
    public sealed class ClearanceCockpit : MonoBehaviour
    {
        public string bridge = "http://127.0.0.1:8765"; public int participant = 1; [Range(1, 3)] public int run = 1; public bool reactive = true, aiPilot; public Sky sky = Sky.Day; [Range(1, 30)] public int earlySeconds = 3; [Range(2, 35)] public int lateSeconds = 14;
        const double Tick = 1.0 / 60; const string Own = "EZY1069", Other = "EZY7554"; float Length { get { return reactive ? 420 : 285; } }

        [Serializable] public class Craft { public string cs; public float x, y, fl, hdg; }
        [Serializable] public class Radio { public int id; public float t, value, heard; public string cs, kind, text, reason; }
        [Serializable] public class State { public float t; public string own; public Craft start; public Craft[] traffic; public Radio[] calls; }
        [Serializable] public class Pos { public double x, y, fl, hdg, t; }
        [Serializable] public class Send { public string cs, kind, reason, say; public int value, heard; }
        [Serializable] public class Fix { public string n; public float x, y; } [Serializable] public class Ring { public double[] p; } [Serializable] public class Chart { public Fix[] fixes; public Ring[] sector; }
        [Serializable] class Net { public double[] w = null; }
        sealed class Seen { public Craft a, b; public double at; public float t; public GameObject go; public Contact c = new Contact(); }
        sealed class Plan { public float T; public string Cs, Kind; public int Value, Heard; }
        static Plan P(float t, string cs, string k, int v, int h = -1) { return new Plan { T = t, Cs = cs, Kind = k, Value = v, Heard = h < 0 ? v : h }; }
        static readonly Plan[][] Sets = {
            new[]{ P(12,Own,"level",310), P(57,Other,"level",120), P(102,Own,"heading",30), P(147,Own,"speed",270), P(192,Own,"level",320,330), P(237,Own,"heading",360) },
            new[]{ P(12,Own,"heading",340), P(57,Own,"speed",300), P(102,Other,"level",80), P(147,Own,"level",270,260), P(192,Own,"heading",20), P(237,Own,"level",280) },
            new[]{ P(12,Own,"speed",270), P(57,Own,"level",310), P(102,Own,"heading",345,335), P(147,Other,"heading",320), P(192,Own,"speed",290), P(237,Own,"level",300) } };
        static readonly string[][] Routes = { new[] { "NATOR", "JIMMI", "STEPP" }, new[] { "JIMMI", "STEPP" }, new[] { "STEPP" } };

        enum Phase { Menu, Preparing, Flying, Results } Phase phase = Phase.Menu; CockpitScene scene; FlightModel own; AssistantTrial trial; ReactiveController atc; List<Plan> plan;
        readonly Dictionary<string, Seen> traffic = new Dictionary<string, Seen>(); readonly Dictionary<string, double[]> fixes = new Dictionary<string, double[]>(); readonly List<double[]> sector = new List<double[]>(); List<Contact> contacts = new List<Contact>();
        readonly HashSet<KeyCode> held = new HashSet<KeyCode>(); readonly StringBuilder trace = new StringBuilder(); const double MaxLag = 8; double acc, clock, airTime, second, before, range = 80; int heardId, orders; double radioUntil, aiAt; Call aiCall; string radio = "", status = "Connecting to BlueBird"; bool begin, names = true, linked; Vector2 scroll; string number = "1";

        void Start()
        {
            scene = new CockpitScene(transform); scene.SetSky(sky); own = Fresh(-2579, -43235, 290, 3); number = participant.ToString();
            var f = Path.Combine(Application.streamingAssetsPath, "ClearanceCockpit", "neural-pilot.json"); if (File.Exists(f)) NeuralPilot.Weights = JsonUtility.FromJson<Net>(File.ReadAllText(f)).w; StartCoroutine(Link());
        }
        static FlightModel Fresh(double x, double y, double fl, double h) { return new FlightModel(x, y, fl, h, 285); }

        // ---- BlueBird: one request at a time, so a reset can never overlap a position report ----
        IEnumerator Link()
        {
            while (true)
            {
                if (!linked) { yield return Get("/map", s => { var c = JsonUtility.FromJson<Chart>(s); foreach (var q in c.fixes) fixes[q.n] = new double[] { q.x, q.y }; foreach (var r in c.sector) sector.Add(r.p); linked = true; status = ""; }); if (!linked) { yield return new WaitForSecondsRealtime(1); continue; } }
                if (begin) { begin = false; phase = Phase.Preparing; status = "Preparing a fresh airspace"; bool ok = false; yield return Post("/reset", "{}", 60, () => ok = true); if (ok) yield return Get("/state", s => Begin(JsonUtility.FromJson<State>(s))); if (phase != Phase.Flying) { phase = Phase.Menu; continue; } }
                if (phase == Phase.Flying)
                {
                    yield return Post("/ownship", JsonUtility.ToJson(new Pos { x = own.X, y = own.Y, fl = own.FlightLevel, hdg = own.Heading, t = clock }), 3, null);
                    yield return Get("/state", s => Receive(JsonUtility.FromJson<State>(s)));
                }
                yield return new WaitForSecondsRealtime(.35f);
            }
        }
        IEnumerator Get(string path, Action<string> done)
        {
            using (var r = UnityWebRequest.Get(bridge + path)) { r.timeout = 5; yield return r.SendWebRequest(); if (r.result == UnityWebRequest.Result.Success) done(r.downloadHandler.text); else status = "No BlueBird connection. Start bluebird_bridge.py. " + r.error; }
        }
        IEnumerator Post(string path, string json, int timeout, Action done)
        {
            using (var r = new UnityWebRequest(bridge + path, "POST"))
            {
                r.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(json)); r.downloadHandler = new DownloadHandlerBuffer(); r.SetRequestHeader("Content-Type", "application/json"); r.timeout = timeout; yield return r.SendWebRequest();
                if (r.result == UnityWebRequest.Result.Success) { if (done != null) done(); yield break; }
                Debug.LogWarning(path + ": " + r.error + " " + r.downloadHandler.text); if (path == "/clearance" && phase == Phase.Flying) { phase = Phase.Menu; status = "Run stopped and not saved: a call did not reach BlueBird."; } else if (path == "/reset") status = "BlueBird could not reset: " + r.error;
            }
        }
        void Begin(State s)
        {
            if (s.own != Own) { status = "Start the bridge with --own " + Own + "."; return; }
            foreach (var q in traffic.Values) Destroy(q.go); traffic.Clear(); own = Fresh(s.start.x, s.start.y, s.start.fl, s.start.hdg); own.Neural = aiPilot;
            int set = AssistantTrial.SetFor(participant, run); trial = new AssistantTrial(own, Own, aiPilot ? Timing.Off : AssistantTrial.TimingFor(participant, run), earlySeconds, lateSeconds);
            plan = Sets[set].Where(p => !reactive || p.Cs != Own).ToList(); atc = reactive ? new ReactiveController(Own, Routes[set].Select(n => fixes[n]), set == 0 ? 380 : 360, s.start.hdg, s.start.fl, 285) : null;
            clock = second = acc = airTime = 0; before = 285; heardId = orders = 0; aiCall = null; radio = ""; trace.Length = 0; status = ""; phase = Phase.Flying; Receive(s);
        }
        void Receive(State s)
        {
            if (phase != Phase.Flying) return; airTime = s.t;
            foreach (var c in s.calls) if (c.id > heardId) { heardId = c.id; var r = trial.Hear(c.cs, c.kind, c.value, c.heard, c.text, c.reason); Say(c.text); aiCall = aiPilot && r.Mine ? r : null; aiAt = clock + 4; }
            var live = new HashSet<string>();
            foreach (var a in s.traffic)
            {
                live.Add(a.cs); Seen q; if (!traffic.TryGetValue(a.cs, out q)) traffic[a.cs] = q = new Seen { a = a, b = a, at = clock, t = s.t, go = scene.Jet(a.cs) };
                if (s.t > q.t) { float dt = s.t - q.t; q.c.Vx = (a.x - q.b.x) / dt; q.c.Vy = (a.y - q.b.y) / dt; q.c.Vfl = (a.fl - q.b.fl) / dt; q.a = Mix(q); q.b = a; q.at = clock; q.t = s.t; }   // glide over the 2 s BlueBird step
            }
            foreach (var k in traffic.Keys.Where(k => !live.Contains(k)).ToList()) { Destroy(traffic[k].go); traffic.Remove(k); }
        }
        Craft Mix(Seen q) { float f = Mathf.Clamp01((float)(clock - q.at) / 2f); return new Craft { cs = q.b.cs, x = Mathf.Lerp(q.a.x, q.b.x, f), y = Mathf.Lerp(q.a.y, q.b.y, f), fl = Mathf.Lerp(q.a.fl, q.b.fl, f), hdg = Mathf.LerpAngle(q.a.hdg, q.b.hdg, f) }; }
        void Say(string s) { radio = s; radioUntil = clock + 7; }
        void Transmit(string cs, string kind, double value, double heard, string reason, string say) { StartCoroutine(Post("/clearance", JsonUtility.ToJson(new Send { cs = cs, kind = kind, value = (int)value, heard = (int)heard, reason = reason, say = say }), 3, null)); }

        void Update()
        {
            contacts = traffic.Values.Select(q => { var m = Mix(q); q.c.Cs = m.cs; q.c.X = m.x; q.c.Y = m.y; q.c.Fl = m.fl; return q.c; }).ToList();
            acc += Math.Min(.1, Time.deltaTime); while (acc >= Tick) { acc -= Tick; own.Step(Tick); if (phase == Phase.Flying) { clock += Tick; trial.Step(Tick); if (aiCall != null && clock >= aiAt) { var r = aiCall; aiCall = null; if (trial.Current == r && r.Inputs == 0 && !r.SaidUnable) { Dial(r.Kind, r.Heard); r.AiSet = r.Heard; } } } }
            // BlueBird is normally under 3 s behind. Further back means the link is lost, so nothing from this run can be trusted.
            if (phase == Phase.Flying && clock - airTime > MaxLag) { phase = Phase.Menu; status = "Run stopped and not saved: the live airspace stopped answering."; }
            if (phase == Phase.Flying) { if (clock >= second) { second++; Second(); } foreach (var c in contacts) trial.Separation(c.X, c.Y, c.Fl); if (clock >= Length) Finish(); }
            foreach (var q in traffic.Values) { var p = new Vector3((float)(q.c.X - own.X), (float)(q.c.Fl * 30.48 - own.H), (float)(q.c.Y - own.Y)); q.go.transform.SetPositionAndRotation(p, Quaternion.Euler(0, Mix(q).hdg, 0)); q.go.transform.localScale = Vector3.one * Mathf.Max(1, p.magnitude / 9000f); }
            float strip = Strip * UiScale / Screen.height; scene.Cam.rect = new Rect(0, strip, 1, 1 - strip); scene.Draw(own, contacts, fixes, sector, range);
        }
        void Second()
        {
            double sep = 999; foreach (var a in contacts) if (Math.Abs(a.Fl - own.FlightLevel) < 9.5) sep = Math.Min(sep, Math.Sqrt((a.X - own.X) * (a.X - own.X) + (a.Y - own.Y) * (a.Y - own.Y)) / 1852);
            trace.Append(string.Join(",", new[] { participant.ToString(), run.ToString(), reactive ? "reactive" : "scripted", aiPilot ? "ai" : "you", AssistantTrial.N(clock, 0), AssistantTrial.N(own.X, 0), AssistantTrial.N(own.Y, 0), AssistantTrial.N(own.FlightLevel, 2), AssistantTrial.N(own.Heading), AssistantTrial.N(own.Cas, 0), AssistantTrial.N(own.Vs / .00508, 0), AssistantTrial.N(own.Phi * Mathf.Rad2Deg), AssistantTrial.N(own.SelHeading), AssistantTrial.N(own.SelLevel), AssistantTrial.N(own.SelSpeed), trial.Current != null && trial.Current.Mine ? trial.Current.Kind : "", trial.Alert != null ? "1" : "0", own.Autopilot ? "1" : "0", sep > 998 ? "" : AssistantTrial.N(sep) })).Append('\n');
            if (atc == null) { if (plan.Count > 0 && clock >= plan[0].T) { var p = plan[0]; plan.RemoveAt(0); Transmit(p.Cs, p.Kind, p.Value, p.Heard, "script", ""); } return; }
            if (clock > Length - 25) return;
            var o = atc.Step(clock, new OwnState { X = own.X, Y = own.Y, Fl = own.FlightLevel, Hdg = own.Heading, Cas = own.Cas, Mach = own.Mach, V = own.V, Vfl = own.Vs / 30.48, Acc = own.Cas - before }, contacts, true); before = own.Cas;
            if (o != null)
            {
                bool fresh = o.Cs == Own && o.Reason != "check" && o.Reason != "repeat" && !o.Text.Contains("negative"), bad = fresh && ++orders % 5 == 2 + (participant + run) % 3;
                Transmit(o.Cs, o.Kind, o.Value, !bad ? o.Value : o.Kind == "heading" ? (o.Value + 10) % 360 : o.Value + 10, o.Reason, o.Text);
            }
            else if (plan.Count > 0 && clock >= plan[0].T && clock - atc.LastCall >= 9) { var p = plan[0]; plan.RemoveAt(0); atc.LastCall = clock; Transmit(p.Cs, p.Kind, p.Value, p.Value, "other", ""); }
        }
        const string TraceHeader = "participant,run,controller,pilot,time_s,east_m,north_m,flight_level,heading,speed_kt,vertical_fpm,bank_deg,set_heading,set_level,set_speed,open_call,alert_showing,autopilot_on,traffic_at_level_nm";
        void Finish()
        {
            phase = Phase.Results; trial.Close(); var a = Path.Combine(Application.persistentDataPath, "clearance_cockpit.csv"); var b = Path.Combine(Application.persistentDataPath, "clearance_cockpit_trace.csv");
            if (!File.Exists(a)) File.WriteAllText(a, AssistantTrial.CsvHeader + "\n"); if (!File.Exists(b)) File.WriteAllText(b, TraceHeader + "\n");
            File.AppendAllText(a, string.Join("\n", trial.Csv(participant, run, reactive, aiPilot, earlySeconds, lateSeconds)) + "\n"); File.AppendAllText(b, trace.ToString()); status = "Saved to " + Application.persistentDataPath;
        }

        void Dial(string kind, double v) { if (kind == "heading") own.SelHeading = v % 360; else if (kind == "level") own.SelLevel = v; else own.SelSpeed = v; }
        void Turn(string kind, int d)
        {
            if (phase != Phase.Flying) return; int step = kind == "level" ? 10 : 5; double v = trial.Selected(kind), n = (d > 0 ? Math.Floor(v / step) + 1 : Math.Ceiling(v / step) - 1) * step;
            Dial(kind, kind == "heading" ? (n + 360) % 360 : kind == "level" ? FlightModel.Clamp(n, 100, 390) : FlightModel.Clamp(n, 240, 330)); if (trial.Current != null) trial.Current.Inputs++;
        }
        void Again() { if (trial.Current != null) { trial.Current.SayAgain++; Say(trial.Current.Text); } }
        void Unable() { if (atc != null && trial.Current != null && trial.Current.Mine && atc.Unable()) { trial.Unable(); radio = ""; } }
        void Stick(bool down, int x, int y) { if (down) own.Autopilot = false; if (x != 0) own.StickX = down ? x : 0; if (y != 0) own.StickY = down ? y : 0; }

        // The page is laid out for at least 1180 x 700 and scaled to the window. The strip under the cockpit belongs to the buttons.
        const float Strip = 66; static float UiScale { get { return Mathf.Min(Screen.width / 1180f, Screen.height / 700f); } }
        static void Fill(Rect r, float shade, float alpha) { var c = GUI.color; GUI.color = new Color(shade, shade * 1.15f, shade * 1.3f, alpha); GUI.DrawTexture(r, Texture2D.whiteTexture); GUI.color = c; }
        static void Note(Rect r, string s) { Fill(r, .06f, .8f); GUI.Box(r, s); }

        // Keys come through IMGUI events, so this works with either Unity input system.
        void OnGUI()
        {
            float k = UiScale; GUI.matrix = Matrix4x4.Scale(new Vector3(k, k, 1)); float w = Screen.width / k, h = Screen.height / k; foreach (var s in new[] { GUI.skin.label, GUI.skin.button, GUI.skin.box, GUI.skin.toggle, GUI.skin.textField }) s.fontSize = 15; GUI.skin.box.wordWrap = GUI.skin.label.wordWrap = true;
            Fill(new Rect(0, h - Strip, w, Strip), .11f, 1);
            if (names && phase == Phase.Flying) Places(k); GUI.Label(new Rect(8, h - 24, w - 16, 24), "<size=11>Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017). Night lights: NASA. Cities: GeoNames.</size>");
            if (scene.Problem != "") GUI.Box(new Rect(w / 2 - 260, 8, 520, 30), scene.Problem); if (phase != Phase.Flying) { Menu(w, h); return; }
            var e = Event.current; if (e.type == EventType.KeyDown || e.type == EventType.KeyUp) { if (Key(e)) e.Use(); return; }
            if (e.type == EventType.MouseDrag) scene.Look(e.delta); if (e.type == EventType.MouseDown && e.clickCount == 2) scene.Look(Vector2.zero);
            if (radio != "" && clock < radioUntil) Note(new Rect(w / 2 - 260, 14, 520, 34), "Controller: " + radio);
            if (trial.Alert != null) { var r = trial.Alert; Note(new Rect(w / 2 - 260, 58, 520, 46), "Assistant: ATC cleared you to " + r.Kind + " " + r.Heard + ". You have " + trial.Selected(r.Kind) + " set."); if (GUI.Button(new Rect(w / 2 - 95, 108, 190, 30), "Assistant is wrong (R)")) trial.EndAlert("rejected"); }
            GUILayout.BeginArea(new Rect(8, h - 60, w - 16, 32)); GUILayout.BeginHorizontal(); if (GUILayout.Button("Say again")) Again(); if (atc != null) { if (GUILayout.Button("Unable")) Unable(); if (GUILayout.Button("Request higher")) atc.Request(1); if (GUILayout.Button("Request lower")) atc.Request(-1); }
            if (GUILayout.Button("Map " + range + " nm")) range = range >= 160 ? 40 : range * 2; if (GUILayout.Button(names ? "Hide place names" : "Place names")) names = !names; if (GUILayout.Button("End run")) { phase = Phase.Menu; status = "Run ended early and not saved."; } GUILayout.FlexibleSpace(); GUILayout.Label("A D heading   W S level   Q E speed   P autopilot   arrows hand fly"); GUILayout.EndHorizontal(); GUILayout.EndArea();
        }
        bool Key(Event e)
        {
            bool down = e.type == EventType.KeyDown, first = down && held.Add(e.keyCode); if (!down) held.Remove(e.keyCode);
            switch (e.keyCode)
            {
                case KeyCode.A: if (down) Turn("heading", -1); return true; case KeyCode.D: if (down) Turn("heading", 1); return true; case KeyCode.W: if (down) Turn("level", 1); return true; case KeyCode.S: if (down) Turn("level", -1); return true;
                case KeyCode.Q: if (down) Turn("speed", -1); return true; case KeyCode.E: if (down) Turn("speed", 1); return true; case KeyCode.P: if (first) own.Autopilot = !own.Autopilot; return true; case KeyCode.R: if (first) trial.EndAlert("rejected"); return true;
                case KeyCode.U: if (first) Unable(); return true; case KeyCode.Space: if (first) Again(); return true; case KeyCode.LeftArrow: Stick(down, -1, 0); return true; case KeyCode.RightArrow: Stick(down, 1, 0); return true; case KeyCode.UpArrow: Stick(down, 0, -1); return true; case KeyCode.DownArrow: Stick(down, 0, 1); return true;
            }
            return false;
        }
        void Places(float k)
        {
            var used = new List<Rect>(); foreach (var c in scene.Cities)
            {
                float x = (float)(c.x - own.X), y = (float)(c.y - own.Y), d = Mathf.Sqrt(x * x + y * y); if (d > (c.p > 5e6f ? 210000 : c.p > 2e5f ? 130000 : 85000)) continue; var p = new Vector3(x, 150 - (float)own.H - d * d / 12742000f, y); if (!scene.ThroughWindow(p)) continue;
                var s = scene.Cam.WorldToScreenPoint(p); if (s.z < 0) continue; var r = new Rect(s.x / k, (Screen.height - s.y) / k - 22, c.n.Length * 9 + 10, 22); if (used.Count >= 12 || used.Any(u => u.Overlaps(r))) continue; used.Add(r); GUI.Label(r, c.n);
            }
        }
        void Menu(float w, float h)
        {
            var sheet = new Rect(w / 2 - 330, h / 2 - 270, 660, 480); Fill(sheet, .08f, .93f); GUILayout.BeginArea(sheet, GUI.skin.box);
            if (phase == Phase.Results)
            {
                GUILayout.Label("<b>" + trial.Rows.Count(r => r.Correct) + " of " + trial.Rows.Count + " calls handled correctly</b>"); scroll = GUILayout.BeginScrollView(scroll);
                foreach (var r in trial.Rows) GUILayout.Label((r.Correct ? "" : "<color=#ffb4a2>") + r.Text + "   " + (r.SaidUnable ? "you said unable" : !r.Mine ? r.Correct ? "left alone" : "you changed a setting" : "you had " + r.Final) + (r.SetAt != null ? ", " + r.SetAt.Value.ToString("0.0", CultureInfo.InvariantCulture) + " s" : "") + (r.Mine && r.Heard != r.Value ? (aiPilot ? ". AI pilot" : ". Assistant") + " heard " + r.Heard : "") + (r.Reply != "" ? ", " + r.Reply : "") + (r.Correct ? "" : "</color>"));
                GUILayout.EndScrollView(); GUILayout.Label(status); if (GUILayout.Button("Next run", GUILayout.Height(34))) { phase = Phase.Menu; status = ""; if (run < 3) run++; else { run = 1; participant++; number = participant.ToString(); } } GUILayout.EndArea(); return;
            }
            GUILayout.Label("<b>When should a cockpit assistant step in?</b>\nYou fly EZY1069 from the Channel toward London. Set what the controller clears you to and leave other aircraft's calls alone. The assistant, or the AI pilot, can mishear.");
            GUI.enabled = phase == Phase.Menu; GUILayout.BeginHorizontal(); GUILayout.Label("Participant", GUILayout.Width(90)); number = GUILayout.TextField(number, 3, GUILayout.Width(60)); int n; if (int.TryParse(number, out n) && n > 0) participant = n; GUILayout.Label("Run", GUILayout.Width(40)); run = GUILayout.SelectionGrid(run - 1, new[] { "1", "2", "3" }, 3) + 1; GUILayout.EndHorizontal();
            reactive = GUILayout.SelectionGrid(reactive ? 1 : 0, new[] { "Scripted controller, 5 min", "Reactive controller, 7 min" }, 2) == 1; aiPilot = GUILayout.SelectionGrid(aiPilot ? 1 : 0, new[] { "You fly, with the assistant", "AI pilot flies, you supervise" }, 2) == 1;
            var pick = (Sky)GUILayout.SelectionGrid((int)sky, new[] { "Day", "Sunset", "Night" }, 3); if (pick != sky) { sky = pick; scene.SetSky(sky); }
            GUILayout.Label("Assistant speaks after " + earlySeconds + " s (early) or " + lateSeconds + " s (late)"); earlySeconds = Mathf.RoundToInt(GUILayout.HorizontalSlider(earlySeconds, 1, 30)); lateSeconds = Mathf.Max(earlySeconds + 1, Mathf.RoundToInt(GUILayout.HorizontalSlider(lateSeconds, 2, 35))); GUILayout.Space(10);
            GUI.enabled = phase == Phase.Menu && linked; if (GUILayout.Button("Start run", GUILayout.Height(38))) begin = true; GUI.enabled = true; GUILayout.Label(status); GUILayout.EndArea();
        }
    }
}
