using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

namespace ClearanceCockpit
{
    public enum Sky { Day, Sunset, Night }

    /// Glyphs from a system monospace font, requested once so the atlas stays put.
    sealed class FontGlyphs : IGlyphs
    {
        public readonly Font Font; readonly int Px; public float Size { get { return Px; } }
        const string All = " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[]_abcdefghijklmnopqrstuvwxyz°";
        /// px: close to the size the text is drawn at, because letters shrunk a long way lose strokes.
        public FontGlyphs(int px) { Px = px; Font = Font.CreateDynamicFontFromOSFont(new[] { "Menlo", "Consolas", "DejaVu Sans Mono", "Courier New" }, Px); Font.RequestCharactersInTexture(All, Px); }
        public bool Get(char c, out Glyph g)
        {
            CharacterInfo i; g = new Glyph(); if (!Font.GetCharacterInfo(c, out i, Px)) { Font.RequestCharactersInTexture(All, Px); if (!Font.GetCharacterInfo(c, out i, Px)) return false; }
            g.MinX = i.minX; g.MinY = i.minY; g.MaxX = i.maxX; g.MaxY = i.maxY; g.Advance = i.advance; Vector2 a = i.uvBottomLeft, b = i.uvBottomRight, d = i.uvTopRight, e = i.uvTopLeft;
            g.U0 = a.x; g.V0 = a.y; g.U1 = b.x; g.V1 = b.y; g.U2 = d.x; g.V2 = d.y; g.U3 = e.x; g.V3 = e.y; return true;
        }
    }

    /// One display. The canvas is drawn into a picture with smaller copies of itself, so it stays readable when it is small on screen.
    sealed class Screen3D
    {
        public readonly DisplayCanvas Canvas; readonly Mesh mesh = new Mesh(); readonly RenderTexture picture; readonly UnityEngine.Rendering.CommandBuffer draw = new UnityEngine.Rendering.CommandBuffer { name = "Display" }; readonly float w, h; readonly Font font; readonly List<Material> mats = new List<Material>();
        readonly List<Vector3> pos = new List<Vector3>(); readonly List<Vector2> uv = new List<Vector2>(); readonly List<Color32> col = new List<Color32>(); readonly bool linear = QualitySettings.activeColorSpace == ColorSpace.Linear;
        public Screen3D(Transform to, Vector3 at, float w, float h, int px, FontGlyphs glyphs)
        {
            this.w = w; this.h = h; font = glyphs.Font; Canvas = new DisplayCanvas(px, Mathf.Round(px * h / w), glyphs); mesh.MarkDynamic(); mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            var g = new GameObject("Display"); g.transform.SetParent(to, false); g.transform.localPosition = at; picture = new RenderTexture(px, Mathf.RoundToInt(px * h / w), 0) { useMipMap = true, autoGenerateMips = false, filterMode = FilterMode.Trilinear, anisoLevel = 4 };
            g.AddComponent<MeshFilter>().sharedMesh = new Mesh { vertices = new[] { new Vector3(-w / 2, -h / 2), new Vector3(-w / 2, h / 2), new Vector3(w / 2, h / 2), new Vector3(w / 2, -h / 2) }, uv = new[] { Vector2.zero, Vector2.up, Vector2.one, Vector2.right }, triangles = new[] { 0, 1, 2, 0, 2, 3 } };
            g.AddComponent<MeshRenderer>().sharedMaterial = new Material(Shader.Find("Unlit/Texture")) { mainTexture = picture };
        }
        public void Show()
        {
            var v = Canvas.Verts; var b = Canvas.Batches; pos.Clear(); uv.Clear(); col.Clear(); int k = 0;
            for (int i = 0; i < v.Count; i++)
            {
                while (k + 1 < b.Count && i >= b[k + 1].Start) k++; var q = v[i]; pos.Add(new Vector3((q.X / Canvas.W - .5f) * w, (.5f - q.Y / Canvas.H) * h, -.00002f * k)); uv.Add(new Vector2(q.U, q.V));
                Color c = new Color32((byte)(q.Rgb >> 16), (byte)(q.Rgb >> 8), (byte)q.Rgb, 255); col.Add(linear ? c.linear : c);
            }
            mesh.Clear(); mesh.SetVertices(pos); mesh.SetUVs(0, uv); mesh.SetColors(col); mesh.subMeshCount = b.Count;
            draw.Clear(); draw.SetRenderTarget(picture); draw.ClearRenderTarget(false, true, Color.black); draw.SetViewProjectionMatrices(Matrix4x4.identity, Matrix4x4.Ortho(-w / 2, w / 2, -h / 2, h / 2, -1, 1));
            for (int s = 0; s < b.Count; s++)
            {
                int end = s + 1 < b.Count ? b[s + 1].Start : v.Count; var ix = new int[end - b[s].Start]; for (int i = 0; i < ix.Length; i++) ix[i] = b[s].Start + i; mesh.SetTriangles(ix, s);
                if (s >= mats.Count) mats.Add(null); bool text = b[s].Text; var m = mats[s]; if (m == null || (m.name == "text") != text) { m = text ? new Material(font.material) : new Material(Shader.Find("Sprites/Default")); m.name = text ? "text" : "shape"; m.renderQueue = 3000 + s; mats[s] = m; }
                if (text) m.mainTexture = font.material.mainTexture; draw.DrawMesh(mesh, Matrix4x4.identity, m, s, 0);
            }
            draw.GenerateMips(picture); Graphics.ExecuteCommandBuffer(draw);
        }
    }

    [Serializable] public class City { public string n; public float p, x, y; public int a; }
    [Serializable] class CityFile { public City[] cities = new City[0]; }

    /// Cabin, displays, satellite ground on a curved earth, clouds, stars and traffic. The cabin stays at the origin and the world moves past it.
    public sealed class CockpitScene
    {
        public readonly Transform Cabin; public readonly Camera Cam; public City[] Cities = new City[0]; readonly Transform world; readonly Light sun; Material lit; readonly FontGlyphs glyphs = new FontGlyphs(32), large = new FontGlyphs(56);
        readonly Screen3D pfd, eng, nd, mcp; readonly Transform[] levers = new Transform[2], dials = new Transform[3]; readonly List<Transform> clouds = new List<Transform>(); readonly List<Vector3> cloudAt = new List<Vector3>(); Material cloudMat;
        Mesh far, near; Transform farT, nearT; Material farM, nearM; Texture2D farTex, nearTex, nightTex; float bent = -9; Vector2 look; int frame; GameObject starField; const float Cy = 55000, Earth = 12742000f; public string Problem = "";

        public CockpitScene(Transform root)
        {
            sun = new GameObject("Sun").AddComponent<Light>(); sun.type = LightType.Directional; sun.transform.SetParent(root); RenderSettings.sun = sun; RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
            Cabin = new GameObject("Cabin").transform; Cabin.SetParent(root); world = new GameObject("World").transform; world.SetParent(root);
            Cam = Camera.main; if (Cam == null) { Cam = new GameObject("Pilot eye").AddComponent<Camera>(); Cam.tag = "MainCamera"; Cam.gameObject.AddComponent<AudioListener>(); }
            Cam.transform.SetParent(Cabin, false); Cam.transform.localPosition = Vector3.zero; Cam.nearClipPlane = .08f; Cam.farClipPlane = 420000; Cam.fieldOfView = 52;
            // cabin
            Color shell = Rgb(0x9ba7ad), dark = Rgb(0x20262b), panel = Rgb(0x59666f), trim = Rgb(0x323b42), knob = Rgb(0x15191c), metal = Rgb(0xb9c0c3);
            Box(Cabin, 0, .1f, 1.18f, .06f, 1.25f, .08f, shell); foreach (int s in new[] { -1, 1 }) { Box(Cabin, s * .92f, -.05f, 1.18f, .1f, 1.1f, .08f, shell, s * 14); Box(Cabin, s * 1.95f, -.1f, 1.18f, .14f, 1.1f, .08f, shell, s * 20); }
            Box(Cabin, 0, .62f, 1.18f, 6, .55f, .1f, shell); Box(Cabin, 0, -.95f, 1.18f, 6, .9f, .1f, shell); Box(Cabin, 0, -.235f, .94f, 3.4f, .05f, .24f, dark); Box(Cabin, 0, -1.2f, 0, 8, .04f, 5, dark);
            var face = Node(Cabin, new Vector3(0, -.475f, .86f), new Vector3(17.2f, 0, 0)); Box(face, 0, -.15f, .035f, 3, .8f, .04f, panel);
            pfd = Display(face, -.31f, .35f, .35f, 640, trim); eng = Display(face, 0, .2f, .36f, 356, trim); nd = Display(face, .31f, .35f, .35f, 640, trim);
            var box = Node(Cabin, new Vector3(0, -.196f, .70f), new Vector3(10.3f, 0, 0)); Box(box, 0, 0, 0, .78f, .072f, .05f, trim); mcp = new Screen3D(box, new Vector3(0, 0, -.0265f), .76f, .0668f, 1024, large);
            float[] dx = { -.163f, .082f, .316f }; for (int i = 0; i < 3; i++) { var d = Node(box, new Vector3(dx[i], 0, -.036f), Vector3.zero); dials[i] = d; Part(PrimitiveType.Cylinder, d, Vector3.zero, new Vector3(.044f, .013f, .044f), knob, new Vector3(90, 0, 0)); Box(d, 0, .009f, -.0135f, .003f, .018f, .002f, metal); }
            var ped = Node(Cabin, new Vector3(0, -.86f, .5f), Vector3.zero); Box(ped, 0, 0, 0, .3f, .2f, .5f, trim); for (int i = 0; i < 2; i++) { levers[i] = Node(ped, new Vector3(i == 0 ? -.045f : .045f, .06f, 0), Vector3.zero); Box(levers[i], 0, .07f, 0, .016f, .15f, .016f, metal); Box(levers[i], 0, .15f, 0, .06f, .03f, .035f, knob); }
            // ground
            farTex = Picture("ground-far.jpg"); nearTex = Picture("ground-near.jpg"); nightTex = Picture("ground-night.jpg"); var f = Path.Combine(Folder, "cities.json"); if (File.Exists(f)) Cities = JsonUtility.FromJson<CityFile>(File.ReadAllText(f)).cities;
            farT = Ground("Ground, 700 km", 350000, 140, out far, out farM); nearT = Ground("Ground, 184 km", 92000, 60, out near, out nearM);
            // clouds and stars
            var puff = Puff(); cloudMat = new Material(Shader.Find("Sprites/Default")) { mainTexture = puff }; var quad = Quad(); var rnd = new System.Random(9);
            for (int i = 0; i < 130; i++) { var g = new GameObject("Cloud"); g.transform.SetParent(world); g.AddComponent<MeshFilter>().sharedMesh = quad; g.AddComponent<MeshRenderer>().sharedMaterial = cloudMat; int bank = i / 5; float s = 2200 + (float)rnd.NextDouble() * 4200; g.transform.localScale = new Vector3(s, s * .42f, 1); clouds.Add(g.transform); cloudAt.Add(new Vector3((Mathf.Sin(bank * 12.9f) * .5f + .5f) * 160000 + ((float)rnd.NextDouble() - .5f) * 14000, 2300 + (float)rnd.NextDouble() * 1500, (Mathf.Sin(bank * 78.2f) * .5f + .5f) * 160000 + ((float)rnd.NextDouble() - .5f) * 14000)); }
            starField = new GameObject("Stars"); starField.transform.SetParent(world); var sm = new Mesh { indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 }; var sv = new List<Vector3>(); var si = new List<int>(); for (int i = 0; i < 1400; i++) { double a = rnd.NextDouble() * 6.283, y = .02 + rnd.NextDouble() * .96, q = Math.Sqrt(1 - y * y); sv.Add(new Vector3((float)(Math.Cos(a) * q), (float)y, (float)(Math.Sin(a) * q)) * 300000); si.Add(i); } sm.SetVertices(sv); sm.SetIndices(si.ToArray(), MeshTopology.Points, 0); starField.AddComponent<MeshFilter>().sharedMesh = sm; starField.AddComponent<MeshRenderer>().sharedMaterial = new Material(Shader.Find("Sprites/Default")) { color = new Color(.87f, .9f, 1) };
            SetSky(Sky.Day);
        }
        static string Folder { get { return Path.Combine(Application.streamingAssetsPath, "ClearanceCockpit"); } }
        Texture2D Picture(string name)
        {
            var f = Path.Combine(Folder, name); var t = new Texture2D(2, 2, TextureFormat.RGB24, true) { wrapMode = TextureWrapMode.Clamp, anisoLevel = 16, filterMode = FilterMode.Trilinear };
            if (File.Exists(f)) t.LoadImage(File.ReadAllBytes(f)); else Problem = "Missing " + name + ": copy the StreamingAssets folder into Assets too."; return t;
        }
        static Color Rgb(int c) { return new Color32((byte)(c >> 16), (byte)(c >> 8), (byte)c, 255); }
        Material Paint(Color c) { if (lit == null) { var s = Shader.Find("Universal Render Pipeline/Lit"); lit = new Material(s != null ? s : Shader.Find("Standard")); } var m = new Material(lit) { color = c }; if (m.HasProperty("_BaseColor")) m.SetColor("_BaseColor", c); if (m.HasProperty("_Smoothness")) m.SetFloat("_Smoothness", .15f); if (m.HasProperty("_Glossiness")) m.SetFloat("_Glossiness", .15f); return m; }
        static Transform Node(Transform to, Vector3 p, Vector3 r) { var t = new GameObject("Part").transform; t.SetParent(to, false); t.localPosition = p; t.localEulerAngles = r; return t; }
        GameObject Part(PrimitiveType t, Transform to, Vector3 p, Vector3 s, Color c, Vector3 r) { var g = GameObject.CreatePrimitive(t); UnityEngine.Object.Destroy(g.GetComponent<Collider>()); g.transform.SetParent(to, false); g.transform.localPosition = p; g.transform.localScale = s; g.transform.localEulerAngles = r; g.GetComponent<Renderer>().sharedMaterial = Paint(c); return g; }
        void Box(Transform to, float x, float y, float z, float w, float h, float d, Color c, float roll = 0) { Part(PrimitiveType.Cube, to, new Vector3(x, y, z), new Vector3(w, h, d), c, new Vector3(0, 0, roll)); }
        Screen3D Display(Transform face, float x, float w, float h, int px, Color trim) { Box(face, x, .005f, 0, w + .035f, h + .035f, .02f, trim); return new Screen3D(face, new Vector3(x, .005f, -.0115f), w, h, px, glyphs); }
        Transform Ground(string name, float half, int n, out Mesh mesh, out Material mat)
        {
            var v = new Vector3[(n + 1) * (n + 1)]; var uv = new Vector2[v.Length]; var ix = new int[n * n * 6]; int k = 0;
            for (int j = 0; j <= n; j++) for (int i = 0; i <= n; i++) { float a = (float)i / n, b = (float)j / n; v[j * (n + 1) + i] = new Vector3((a * 2 - 1) * half, 0, (b * 2 - 1) * half); uv[j * (n + 1) + i] = new Vector2(a, b); }
            for (int j = 0; j < n; j++) for (int i = 0; i < n; i++) { int a = j * (n + 1) + i, b = a + n + 1; ix[k++] = a; ix[k++] = b; ix[k++] = a + 1; ix[k++] = a + 1; ix[k++] = b; ix[k++] = b + 1; }
            mesh = new Mesh { indexFormat = UnityEngine.Rendering.IndexFormat.UInt32, vertices = v, uv = uv, triangles = ix }; mesh.MarkDynamic(); mesh.bounds = new Bounds(Vector3.zero, Vector3.one * 1e6f);
            var g = new GameObject(name); g.transform.SetParent(world); g.AddComponent<MeshFilter>().sharedMesh = mesh; mat = new Material(Shader.Find("Unlit/Texture")); g.AddComponent<MeshRenderer>().sharedMaterial = mat; return g.transform;
        }
        static void Bend(Mesh m, double dx, double dy, float lift) { var v = m.vertices; for (int i = 0; i < v.Length; i++) { double x = v[i].x + dx, y = v[i].z + dy; v[i].y = lift - (float)((x * x + y * y) / Earth); } m.vertices = v; }
        static Mesh Quad() { return new Mesh { vertices = new[] { new Vector3(-.5f, -.5f), new Vector3(-.5f, .5f), new Vector3(.5f, .5f), new Vector3(.5f, -.5f) }, uv = new[] { Vector2.zero, Vector2.up, Vector2.one, Vector2.right }, colors32 = new[] { new Color32(255, 255, 255, 255), new Color32(255, 255, 255, 255), new Color32(255, 255, 255, 255), new Color32(255, 255, 255, 255) }, triangles = new[] { 0, 1, 2, 0, 2, 3 } }; }
        static Texture2D Puff()
        {
            const int w = 128, h = 64; var px = new Color[w * h]; var r = new System.Random(3); var blobs = new List<Vector4>(); for (int i = 0; i < 40; i++) { float x = 20 + (float)r.NextDouble() * 88, k = 1 - Mathf.Abs(x - 64) / 66, s = 6 + (float)r.NextDouble() * 13 * k; blobs.Add(new Vector4(x, 17 + (float)r.NextDouble() * 24 * k + s * .3f, s, 0)); }
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { float a = 0; foreach (var b in blobs) { float d = Mathf.Sqrt((x - b.x) * (x - b.x) + (y - b.y) * (y - b.y)) / b.z; if (d < 1) a = 1 - (1 - a) * (1 - .5f * (1 - d)); } float l = Mathf.Lerp(.8f, 1, y / 44f); px[y * w + x] = new Color(l, l, l, a); }
            var t = new Texture2D(w, h, TextureFormat.RGBA32, true) { wrapMode = TextureWrapMode.Clamp }; t.SetPixels(px); t.Apply(); return t;
        }
        /// Day uses the pictures as they are; sunset and night are mixed once, in memory.
        public void SetSky(Sky s)
        {
            bool night = s == Sky.Night, dusk = s == Sky.Sunset; Color haze = night ? new Color(.04f, .055f, .095f) : dusk ? new Color(.93f, .66f, .48f) : new Color(.74f, .82f, .88f);
            sun.transform.rotation = Quaternion.LookRotation(-(night ? new Vector3(.3f, .5f, .8f) : dusk ? new Vector3(-.8f, .055f, .6f) : new Vector3(.62f, .42f, .66f))); sun.intensity = night ? .06f : dusk ? .8f : 1.1f; sun.color = dusk ? new Color(1, .69f, .5f) : new Color(1, .94f, .84f);
            RenderSettings.ambientLight = night ? new Color(.07f, .08f, .1f) : dusk ? new Color(.36f, .31f, .32f) : new Color(.55f, .6f, .65f); RenderSettings.fog = true; RenderSettings.fogMode = FogMode.Exponential; RenderSettings.fogDensity = 1f / (night ? 210000 : 125000); RenderSettings.fogColor = haze;
            var box = Shader.Find("Skybox/Procedural"); if (box != null && !night) { var m = new Material(box); m.SetColor("_GroundColor", haze); m.SetFloat("_AtmosphereThickness", dusk ? 1.3f : .9f); m.SetFloat("_Exposure", dusk ? 1.1f : 1.25f); RenderSettings.skybox = m; Cam.clearFlags = CameraClearFlags.Skybox; } else { Cam.clearFlags = CameraClearFlags.SolidColor; Cam.backgroundColor = night ? new Color(.012f, .018f, .042f) : haze; }
            starField.SetActive(night); cloudMat.color = night ? new Color(.16f, .19f, .25f, .35f) : dusk ? new Color(.94f, .73f, .63f, .92f) : new Color(1, 1, 1, .92f);
            farM.mainTexture = s == Sky.Day ? farTex : Tone(farTex, 1536, 700000, night); nearM.mainTexture = s == Sky.Day ? nearTex : Tone(nearTex, 3072, 184000, night);
        }
        Texture2D Tone(Texture2D src, int n, float size, bool night)
        {
            var p = new Color32[n * n]; var day = src.GetPixels32(0); int w = src.width, h = src.height; var lamp = nightTex.GetPixels32(0); int lw = nightTex.width, lh = nightTex.height; var r = new System.Random(2);
            for (int y = 0; y < n; y++) for (int x = 0; x < n; x++)
            {
                Color32 c = day[(int)((y + .5f) / n * h) * w + (int)((x + .5f) / n * w)]; float R = c.r / 255f, G = c.g / 255f, B = c.b / 255f;
                if (!night) { p[y * n + x] = new Color(R * .72f, G * .57f, B * .48f, 1); continue; }
                float u = (((x + .5f) / n - .5f) * size / 700000 + .5f) * lw - .5f, v = (((y + .5f) / n - .5f) * size / 700000 + .5f) * lh - .5f; int i = Mathf.Clamp((int)u, 0, lw - 2), j = Mathf.Clamp((int)v, 0, lh - 2); float fu = Mathf.Clamp01(u - i), fv = Mathf.Clamp01(v - j);
                float q = Mathf.Lerp(Mathf.Lerp(lamp[j * lw + i].r, lamp[j * lw + i + 1].r, fu), Mathf.Lerp(lamp[(j + 1) * lw + i].r, lamp[(j + 1) * lw + i + 1].r, fu), fv) / 255f; q = Mathf.Pow(Mathf.Max(q - .12f, 0), 1.6f);
                double k = r.NextDouble(); float grain = .1f + (float)(k * k * k) * 2.4f * (.35f + 1.6f * (R * .4f + G * .4f + B * .2f)); p[y * n + x] = new Color(R * .055f + q * grain * 1.15f, G * .055f + q * grain * .86f, B * .055f + q * grain * .55f, 1);
            }
            var t = new Texture2D(n, n, TextureFormat.RGB24, true) { wrapMode = TextureWrapMode.Clamp, anisoLevel = 16, filterMode = FilterMode.Trilinear }; t.SetPixels32(p); t.Apply(); return t;
        }
        public void Look(Vector2 d) { look = d == Vector2.zero ? d : new Vector2(Mathf.Clamp(look.x - d.x * .15f, -60, 60), Mathf.Clamp(look.y - d.y * .15f, -30, 35)); }
        public GameObject Jet(string cs)
        {
            var g = new GameObject(cs); g.transform.SetParent(world); Color w = new Color(.95f, .95f, .94f), k = new Color(.84f, .35f, .19f);
            Part(PrimitiveType.Capsule, g.transform, Vector3.zero, new Vector3(4, 19, 4), w, new Vector3(90, 0, 0)); foreach (int s in new[] { -1, 1 }) { Part(PrimitiveType.Cube, g.transform, new Vector3(s * 9, -.6f, -2), new Vector3(18, .5f, 5), w, new Vector3(0, s * 18, 0)); Part(PrimitiveType.Cube, g.transform, new Vector3(s * 3.4f, 1, -16), new Vector3(7, .4f, 3), w, new Vector3(0, s * 18, 0)); Part(PrimitiveType.Capsule, g.transform, new Vector3(s * 6.2f, -1.9f, 1), new Vector3(2.2f, 2.4f, 2.2f), k, new Vector3(90, 0, 0)); }
            Part(PrimitiveType.Cube, g.transform, new Vector3(0, 4.5f, -16), new Vector3(.5f, 7, 4), k, new Vector3(-25, 0, 0)); return g;
        }
        public void Draw(FlightModel o, List<Contact> list, IDictionary<string, double[]> fixes, List<double[]> sector, double range)
        {
            float pitch = (float)((o.Gamma + o.Alpha) * Mathf.Rad2Deg), bank = (float)(o.Phi * Mathf.Rad2Deg); Cabin.rotation = Quaternion.Euler(-pitch, (float)o.Heading, -bank); Cam.transform.localRotation = Quaternion.Euler(14.5f + look.y, look.x, 0);
            var g = new Vector3((float)-o.X, (float)-o.H, (float)(Cy - o.Y)); farT.position = nearT.position = g; if (Time.time - bent > .5f) { bent = Time.time; Bend(far, -o.X, Cy - o.Y, 0); Bend(near, -o.X, Cy - o.Y, 25); }
            for (int i = 0; i < clouds.Count; i++) { var c = cloudAt[i]; float x = Mathf.Repeat((float)(c.x - o.X) , 160000) - 80000, z = Mathf.Repeat((float)(c.z - o.Y), 160000) - 80000; bool on = x * x + z * z < 72000f * 72000f; clouds[i].gameObject.SetActive(on); if (!on) continue; clouds[i].position = new Vector3(x, c.y - (float)o.H - (x * x + z * z) / Earth, z); clouds[i].rotation = Quaternion.LookRotation(clouds[i].position); }
            for (int i = 0; i < 2; i++) levers[i].localRotation = Quaternion.Euler(-32 + (float)o.Power * 57, 0, 0);
            dials[0].localRotation = Quaternion.Euler(0, 0, -(float)(o.SelSpeed / 5 * 23)); dials[1].localRotation = Quaternion.Euler(0, 0, -(float)(o.SelHeading / 5 * 23)); dials[2].localRotation = Quaternion.Euler(0, 0, -(float)(o.SelLevel / 10 * 23));
            int n = frame++ % 6; if (n % 3 == 0) { Displays.Flight(pfd.Canvas, o); pfd.Show(); } if (n == 1) { Displays.Map(nd.Canvas, o, list, fixes, sector, range); nd.Show(); } if (n == 2) { Displays.Engines(eng.Canvas, o); eng.Show(); } if (n == 4) { Displays.Selector(mcp.Canvas, o); mcp.Show(); }
        }
        /// Is this world point visible through a window rather than behind the panel?
        public bool ThroughWindow(Vector3 p) { var q = Cabin.InverseTransformPoint(p); if (q.z < 1) return false; float x = Mathf.Abs(q.x / q.z), y = q.y / q.z; return y > -.205f && y < .27f && (x > .035f && x < .70f || x > .93f && x < 1.45f && y < .14f); }
    }
}
