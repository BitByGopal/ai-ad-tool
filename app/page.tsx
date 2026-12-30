"use client";
import { useEffect, useRef, useState, type CSSProperties, type ChangeEvent } from "react";
import { drawFrame, loadImg, recordAd, W, H, type Ad, type Assets, type Look } from "./lib/video";

const tones = ["Professional", "Casual", "Energetic", "Luxury", "Friendly"];
const lengths = ["15 seconds", "30 seconds", "60 seconds"];
const audiences = ["General", "Young Adults (18-25)", "Professionals", "Parents", "Seniors"];
const baseLooks: (Look & { name: string })[] = [
  { name: "Coral", bg: "#1a1a2e", accent: "#e94560" },
  { name: "Amber", bg: "#0f3460", accent: "#f5a623" },
  { name: "Green", bg: "#16213e", accent: "#0f9b58" },
];

type Site = { url: string; title: string; themeColor: string; logo: string; images: string[]; words: number };

const card: CSSProperties = { background: "#0d0d1a", border: "1px solid #ffffff15", borderRadius: 16, padding: 18 };
const label: CSSProperties = { fontWeight: 600, marginBottom: 12, fontSize: 15 };
const input: CSSProperties = {
  display: "block", width: "100%", background: "#ffffff10", border: "1px solid #ffffff25", borderRadius: 8,
  padding: "10px 12px", color: "#fff", fontSize: 14, marginTop: 4, marginBottom: 12, boxSizing: "border-box",
};
const chip = (on: boolean, color = "#e94560"): CSSProperties => ({
  background: on ? color : "#ffffff10", border: `1px solid ${on ? color : "#ffffff20"}`, borderRadius: 8,
  padding: "8px 14px", color: "#fff", cursor: "pointer", fontSize: 13,
});

export default function Home() {
  const [url, setUrl] = useState("");
  const [step, setStep] = useState<"input" | "loading" | "result">("input");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const [tone, setTone] = useState("Professional");
  const [length, setLength] = useState("15 seconds");
  const [audience, setAudience] = useState("General");
  const [ad, setAd] = useState<Ad | null>(null);
  const [site, setSite] = useState<Site | null>(null);
  const [assets, setAssets] = useState<Assets>({ logo: null, images: [] });
  const [looks, setLooks] = useState(baseLooks);
  const [look, setLook] = useState(0);
  const [exporting, setExporting] = useState(-1);
  const [madeWith, setMadeWith] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const seconds = parseInt(length);
  const host = site ? new URL(site.url).hostname.replace(/^www\./, "") : "";

  // Live preview: plays the ad in a loop
  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (step !== "result" || !ad || !ctx || exporting >= 0) return;
    const begin = performance.now();
    let id = 0;
    const tick = () => {
      const t = (((performance.now() - begin) / 1000) % seconds) / seconds;
      drawFrame(ctx, t, ad, assets, looks[look], host);
      id = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(id);
  }, [step, ad, assets, looks, look, seconds, host, exporting]);

  const handleGenerate = async () => {
    if (!url.trim()) return setError("Please enter a website address.");
    const before = step;
    setError("");
    setStep("loading");
    setProgress(5);
    const timer = setInterval(() => setProgress((p) => Math.min(92, p + 4)), 500);
    try {
      const res = await fetch("/api/generate-ad", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, tone, length, audience }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ad) throw new Error(data.error || "Something went wrong. Please try again.");
      const next: Site = data.site;
      const sameSite = before === "result" && site?.url === next.url;
      if (!sameSite) {
        const [logo, ...images] = await Promise.all([next.logo, ...next.images].map(loadImg));
        setAssets({
          logo: logo ?? null,
          images: images.filter((i): i is HTMLImageElement => !!i && i.naturalWidth >= 300 && i.naturalHeight >= 150),
        });
        setLooks(next.themeColor ? [{ name: "Brand", bg: "#12121f", accent: next.themeColor }, ...baseLooks] : baseLooks);
        setLook(0);
      }
      setSite(next);
      setAd(data.ad);
      setMadeWith(`${tone}|${audience}`);
      setStep("result");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      setStep(before === "result" ? "result" : "input");
    } finally {
      clearInterval(timer);
    }
  };

  const handleExport = async () => {
    if (!ad || !canvasRef.current) return;
    setError("");
    setExporting(0);
    try {
      const { blob, ext } = await recordAd(
        canvasRef.current, seconds, (ctx, t) => drawFrame(ctx, t, ad, assets, looks[look], host), setExporting,
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${host.replace(/[^a-z0-9]+/gi, "-")}-ad-${seconds}s.${ext}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The video could not be made. Please try again.");
    } finally {
      setExporting(-1);
    }
  };

  const handleUpload = (kind: "logo" | "image") => async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const img = await loadImg(URL.createObjectURL(file));
    if (!img) return setError("That file is not an image this browser can open.");
    setError("");
    setAssets((a) => (kind === "logo" ? { ...a, logo: img } : { ...a, images: [img, ...a.images].slice(0, 6) }));
  };

  const edit = (key: "businessName" | "headline" | "subheadline" | "cta") => (e: ChangeEvent<HTMLInputElement>) =>
    setAd((a) => a && { ...a, [key]: e.target.value });

  const busy = exporting >= 0;
  const errorBox = error && (
    <p role="alert" style={{ background: "#e9456020", border: "1px solid #e9456060", borderRadius: 10, padding: "12px 16px", fontSize: 14, margin: "16px 0" }}>{error}</p>
  );

  return (
    <main style={{ minHeight: "100vh", background: "#050510", color: "#fff", fontFamily: "'Segoe UI', sans-serif" }}>
      <header style={{ borderBottom: "1px solid #ffffff15", padding: "16px 24px", display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ width: 32, height: 32, background: "linear-gradient(135deg, #e94560, #f5a623)", borderRadius: 8 }} />
        <span style={{ fontSize: 20, fontWeight: 700 }}>AdForge <span style={{ color: "#e94560" }}>AI</span></span>
        <span style={{ marginLeft: "auto", background: "#ffffff10", border: "1px solid #ffffff20", borderRadius: 20, padding: "4px 12px", fontSize: 12, color: "#aaa" }}>Prototype v0.2</span>
      </header>

      {step === "input" && (
        <section style={{ maxWidth: 700, margin: "0 auto", padding: "80px 24px", textAlign: "center" }}>
          <h1 style={{ fontSize: "clamp(32px, 6vw, 52px)", fontWeight: 800, lineHeight: 1.15, marginBottom: 20 }}>
            Turn Any URL Into a<br /><span style={{ color: "#f0684f" }}>Video Ad</span>
          </h1>
          <p style={{ color: "#999", fontSize: 18, marginBottom: 36 }}>
            Paste a website. The tool reads it, writes the ad and makes a video you can edit and download.
          </p>
          <form onSubmit={(e) => { e.preventDefault(); void handleGenerate(); }}
            style={{ display: "flex", flexWrap: "wrap", gap: 8, background: "#0d0d1a", border: "1px solid #ffffff15", borderRadius: 16, padding: 8 }}>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://yourwebsite.com" aria-label="Website address"
              inputMode="url" autoCapitalize="none"
              style={{ flex: "1 1 240px", background: "transparent", border: "none", padding: "14px 16px", color: "#fff", fontSize: 16 }} />
            <button style={{ flex: "0 1 auto", background: "linear-gradient(135deg, #e94560, #c73652)", border: "none", borderRadius: 12, padding: "14px 28px", color: "#fff", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>
              Generate Ad →
            </button>
          </form>
          {errorBox}
        </section>
      )}

      {step === "loading" && (
        <section style={{ maxWidth: 500, margin: "0 auto", padding: "100px 24px", textAlign: "center" }}>
          <h2 style={{ fontSize: 26, fontWeight: 700, marginBottom: 10 }}>Making your ad...</h2>
          <p style={{ color: "#999", marginBottom: 32 }}>{progress < 35 ? "Reading the website" : "Writing the ad"}</p>
          <div style={{ background: "#0d0d1a", borderRadius: 100, height: 8, overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${progress}%`, background: "linear-gradient(90deg, #e94560, #f5a623)", transition: "width 0.5s ease" }} />
          </div>
        </section>
      )}

      {step === "result" && ad && site && (
        <section style={{ maxWidth: 1200, margin: "0 auto", padding: "24px 16px", display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 560px", minWidth: 0 }}>
            <canvas ref={canvasRef} width={W} height={H} aria-label="Video ad preview"
              style={{ width: "100%", display: "block", borderRadius: 16, border: "1px solid #ffffff20" }} />
            <p style={{ color: "#999", fontSize: 13, margin: "10px 2px" }}>
              Read from {host}: {site.words} words, {site.images.length} {site.images.length === 1 ? "image" : "images"}{site.logo ? ", logo" : ""}. The downloaded video also has music.
            </p>
            {errorBox}
            <button onClick={handleExport} disabled={busy}
              style={{ width: "100%", background: "linear-gradient(135deg, #e94560, #c73652)", border: "none", borderRadius: 12, padding: 16, color: "#fff", fontWeight: 700, fontSize: 16, cursor: busy ? "wait" : "pointer" }}>
              {busy ? `Recording video... ${exporting}%` : "Download Video Ad"}
            </button>
            {busy && <p style={{ color: "#999", fontSize: 13, marginTop: 8 }}>This takes {seconds} seconds. Keep this tab open.</p>}

            <fieldset disabled={busy} style={{ ...card, marginTop: 16 }}>
              <p style={label}>Edit the ad</p>
              {([["businessName", "Business name"], ["headline", "Headline"], ["subheadline", "Supporting line"], ["cta", "Button"]] as const).map(([k, name]) => (
                <label key={k} style={{ fontSize: 13, color: "#aaa" }}>{name}
                  <input value={ad[k]} onChange={edit(k)} style={input} />
                </label>
              ))}
              {ad.points.map((p, i) => (
                <label key={i} style={{ fontSize: 13, color: "#aaa" }}>Scene {i + 1}
                  <input value={p} style={input}
                    onChange={(e) => setAd({ ...ad, points: ad.points.map((x, j) => (j === i ? e.target.value : x)) })} />
                </label>
              ))}
              <label style={{ fontSize: 13, color: "#aaa" }}>Caption to post with the video
                <textarea value={ad.body} rows={3} onChange={(e) => setAd({ ...ad, body: e.target.value })} style={{ ...input, marginBottom: 0 }} />
              </label>
            </fieldset>
          </div>

          <fieldset disabled={busy} style={{ flex: "1 1 300px", maxWidth: 420, minWidth: 0, border: "none", padding: 0, display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={card}>
              <p style={label}>Ad length</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {lengths.map((l) => <button key={l} aria-pressed={length === l} onClick={() => setLength(l)} style={chip(length === l)}>{l}</button>)}
              </div>
            </div>
            <div style={card}>
              <p style={label}>Colors</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {looks.map((l, i) => (
                  <button key={l.name} aria-pressed={i === look} onClick={() => setLook(i)} style={{ ...chip(false), borderColor: i === look ? "#fff" : "#ffffff20" }}>
                    <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 5, background: l.accent, marginRight: 8 }} />{l.name}
                  </button>
                ))}
              </div>
            </div>
            <div style={card}>
              <p style={label}>Logo and images</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {(["logo", "image"] as const).map((k) => (
                  <label key={k} style={chip(false)}>{k === "logo" ? "Upload logo" : "Add image"}
                    <input type="file" accept="image/*" onChange={handleUpload(k)} style={{ display: "none" }} />
                  </label>
                ))}
                {assets.logo && <button onClick={() => setAssets({ ...assets, logo: null })} style={chip(false)}>Remove logo</button>}
              </div>
              {assets.images.length > 0 && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginTop: 12 }}>
                  {assets.images.map((img, i) => (
                    <button key={i} title="Remove this image" aria-label={`Remove image ${i + 1}`}
                      onClick={() => setAssets({ ...assets, images: assets.images.filter((_, j) => j !== i) })}
                      style={{ height: 56, borderRadius: 8, border: "1px solid #ffffff25", cursor: "pointer", color: "#fff", background: `linear-gradient(#0006, #0006), url("${img.src}") center / cover` }}>✕</button>
                  ))}
                </div>
              )}
            </div>
            <div style={card}>
              <p style={label}>Rewrite the ad</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                {tones.map((x) => <button key={x} aria-pressed={tone === x} onClick={() => setTone(x)} style={chip(tone === x)}>{x}</button>)}
              </div>
              <select value={audience} onChange={(e) => setAudience(e.target.value)} aria-label="Target audience" style={{ ...input, background: "#1a1a2a" }}>
                {audiences.map((a) => <option key={a}>{a}</option>)}
              </select>
              <button onClick={handleGenerate} style={{ ...chip(madeWith !== `${tone}|${audience}`), width: "100%", padding: 12, fontWeight: 600 }}>Regenerate with AI</button>
            </div>
            <button onClick={() => { setStep("input"); setUrl(""); setAd(null); setSite(null); setError(""); }}
              style={{ background: "transparent", border: "1px solid #ffffff20", borderRadius: 12, padding: 12, color: "#aaa", cursor: "pointer", fontSize: 14 }}>
              ← New website
            </button>
          </fieldset>
        </section>
      )}
    </main>
  );
}
