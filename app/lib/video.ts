export type Ad = {
  businessName: string;
  headline: string;
  subheadline: string;
  points: string[];
  body: string;
  cta: string;
};

export type Assets = { logo: HTMLImageElement | null; images: HTMLImageElement[] };
export type Look = { bg: string; accent: string };

export const W = 1280;
export const H = 720;

const FONT = "'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const ease = (n: number) => 1 - Math.pow(1 - clamp(n), 3);

export function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth ? img : null);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function textOn(hex: string) {
  const h = hex.length === 4 ? hex.replace(/[^#]/g, "$&$&") : hex;
  const n = parseInt(h.slice(1), 16);
  const light = ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
  return light > 150 ? "#111111" : "#ffffff";
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// Draws wrapped text, shrinking it until it fits, and returns the y below it
function drawText(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number,
  o: { size: number; weight: number; color: string; width: number; maxLines: number; align?: CanvasTextAlign },
) {
  let size = o.size;
  let lines: string[] = [];
  for (; size > 18; size -= 2) {
    ctx.font = `${o.weight} ${size}px ${FONT}`;
    lines = wrap(ctx, text, o.width);
    if (lines.length <= o.maxLines && lines.every((l) => ctx.measureText(l).width <= o.width)) break;
  }
  ctx.fillStyle = o.color;
  ctx.textAlign = o.align ?? "left";
  ctx.textBaseline = "top";
  for (const l of lines) {
    ctx.fillText(l, x, y);
    y += size * 1.18;
  }
  return y;
}

function drawBackground(ctx: CanvasRenderingContext2D, img: HTMLImageElement | undefined, look: Look, p: number, index: number) {
  ctx.fillStyle = look.bg;
  ctx.fillRect(0, 0, W, H);
  if (img) {
    const zoom = 1.04 + 0.1 * p;
    const s = Math.max(W / img.naturalWidth, H / img.naturalHeight) * zoom;
    const w = img.naturalWidth * s;
    const h = img.naturalHeight * s;
    const drift = (index % 2 ? 1 : -1) * 18 * p;
    ctx.drawImage(img, (W - w) / 2 + drift, (H - h) / 2, w, h);
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, "rgba(5,5,16,0.92)");
    g.addColorStop(0.6, "rgba(5,5,16,0.68)");
    g.addColorStop(1, "rgba(5,5,16,0.3)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  } else {
    const g = ctx.createRadialGradient(W * 0.8, H * (0.25 + 0.2 * p), 40, W * 0.8, H * 0.3, 700);
    g.addColorStop(0, `${look.accent}66`);
    g.addColorStop(1, `${look.accent}00`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawBrand(ctx: CanvasRenderingContext2D, ad: Ad, logo: HTMLImageElement | null, y: number, center: boolean) {
  ctx.font = `700 30px ${FONT}`;
  const name = ad.businessName.slice(0, 40);
  const textW = ctx.measureText(name).width;
  let lw = 0;
  let lh = 0;
  if (logo) {
    const s = Math.min(56 / logo.naturalHeight, 200 / logo.naturalWidth);
    lw = logo.naturalWidth * s;
    lh = logo.naturalHeight * s;
  }
  const box = logo ? lw + 24 : 0;
  let x = center ? (W - (box + (box ? 18 : 0) + textW)) / 2 : 80;
  if (logo) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(x, y, box, 80, 14);
    ctx.fill();
    ctx.drawImage(logo, x + 12, y + (80 - lh) / 2, lw, lh);
    x += box + 18;
  }
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(name, x, y + 40);
}

// Draws one frame. t runs from 0 (start) to 1 (end), whatever the ad length is.
export function drawFrame(ctx: CanvasRenderingContext2D, t: number, ad: Ad, assets: Assets, look: Look, host: string) {
  const points = ad.points.filter((p) => p.trim());
  const span = 0.48 / Math.max(1, points.length);
  const cuts = [0, 0.28, ...points.slice(1).map((_, i) => 0.28 + span * (i + 1)), 0.76, 1];
  let scene = 0;
  while (scene < cuts.length - 2 && t >= cuts[scene + 1]) scene++;
  const p = clamp((t - cuts[scene]) / (cuts[scene + 1] - cuts[scene]));
  const last = scene === cuts.length - 2;
  const img = assets.images.length ? assets.images[scene % assets.images.length] : undefined;
  const into = (delay: number) => ease((p - delay) / 0.16);
  const step = (delay: number, draw: (dy: number) => void) => {
    const e = into(delay);
    ctx.save();
    ctx.globalAlpha = e;
    draw((1 - e) * 36);
    ctx.restore();
  };

  drawBackground(ctx, img, look, p, scene);

  if (last) {
    ctx.fillStyle = "rgba(5,5,16,0.5)";
    ctx.fillRect(0, 0, W, H);
    step(0, (dy) => drawBrand(ctx, ad, assets.logo, 130 + dy, true));
    step(0.08, (dy) => {
      drawText(ctx, ad.headline, W / 2, 255 + dy, { size: 58, weight: 800, color: "#fff", width: 1000, maxLines: 2, align: "center" });
    });
    step(0.2, (dy) => {
      ctx.font = `700 34px ${FONT}`;
      const w = ctx.measureText(ad.cta).width + 96;
      const pulse = 1 + 0.02 * Math.sin(p * 30);
      ctx.translate(W / 2, 470 + dy);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = look.accent;
      ctx.beginPath();
      ctx.roundRect(-w / 2, -42, w, 84, 18);
      ctx.fill();
      ctx.fillStyle = textOn(look.accent);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(ad.cta, 0, 2);
    });
    step(0.3, (dy) => {
      drawText(ctx, host, W / 2, 560 + dy, { size: 30, weight: 600, color: "#fff", width: 1000, maxLines: 1, align: "center" });
    });
  } else if (scene === 0) {
    step(0, (dy) => drawBrand(ctx, ad, assets.logo, 80 + dy, false));
    step(0.1, (dy) => {
      ctx.fillStyle = look.accent;
      ctx.fillRect(80, 232 + dy, 90 * into(0.1), 8);
      const y = drawText(ctx, ad.headline, 80, 264 + dy, { size: 78, weight: 800, color: "#fff", width: 900, maxLines: 3 });
      drawText(ctx, ad.subheadline, 80, y + 18, { size: 36, weight: 600, color: "#e6e6ee", width: 900, maxLines: 2 });
    });
  } else {
    step(0, (dy) => {
      ctx.font = `800 30px ${FONT}`;
      ctx.fillStyle = look.accent;
      ctx.beginPath();
      ctx.roundRect(80, 250 + dy, 64, 64, 14);
      ctx.fill();
      ctx.fillStyle = textOn(look.accent);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(scene), 112, 283 + dy);
    });
    step(0.06, (dy) => {
      drawText(ctx, points[scene - 1] ?? "", 80, 340 + dy, { size: 64, weight: 800, color: "#fff", width: 880, maxLines: 3 });
    });
    ctx.font = `600 24px ${FONT}`;
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(ad.businessName.slice(0, 40), 80, 100);
  }

  // Quick flash of black between scenes, and a fade at the very end
  const edge = Math.max(scene ? 1 - p / 0.05 : 0, t > 0.985 ? (t - 0.985) / 0.015 : 0);
  if (edge > 0) {
    ctx.fillStyle = `rgba(5,5,16,${clamp(edge)})`;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.fillStyle = look.accent;
  ctx.fillRect(0, H - 8, W * t, 8);
}

// Simple original background music, made in the browser so there is no licence to pay for
function scheduleMusic(ac: AudioContext, out: AudioNode, seconds: number) {
  const master = ac.createGain();
  const t0 = ac.currentTime + 0.05;
  master.gain.setValueAtTime(0.0001, t0);
  master.gain.exponentialRampToValueAtTime(1.3, t0 + 0.6);
  master.gain.setValueAtTime(1.3, t0 + seconds - 1.6);
  master.gain.exponentialRampToValueAtTime(0.0001, t0 + seconds - 0.1);
  master.connect(out);
  const note = (freq: number, at: number, len: number, vol: number, type: OscillatorType) => {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g).connect(master);
    o.start(at);
    o.stop(at + len + 0.05);
  };
  const chords = [[261.6, 329.6, 392], [196, 246.9, 392], [220, 261.6, 329.6], [174.6, 220, 349.2]];
  for (let i = 0; i * 2 < seconds; i++) {
    const c = chords[i % 4];
    const at = t0 + i * 2;
    note(c[0] / 2, at, 1.9, 0.3, "triangle");
    c.forEach((f) => note(f, at, 2.1, 0.09, "sine"));
    for (let k = 0; k < 8; k++) note(c[k % 3] * 2, at + k * 0.25, 0.3, 0.07, "triangle");
  }
}

export async function recordAd(
  canvas: HTMLCanvasElement, seconds: number, draw: (ctx: CanvasRenderingContext2D, t: number) => void,
  onProgress: (n: number) => void,
) {
  if (typeof MediaRecorder === "undefined" || !canvas.captureStream) {
    throw new Error("This browser can't make videos. Please use the latest Chrome or Edge.");
  }
  const mime = ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4;codecs=avc1.42E01F,opus", "video/webm;codecs=vp9,opus", "video/webm", "video/mp4"]
    .find((m) => MediaRecorder.isTypeSupported(m));
  const ctx = canvas.getContext("2d")!;
  draw(ctx, 0);

  const ac = new AudioContext();
  await ac.resume();
  const dest = ac.createMediaStreamDestination();
  const stream = canvas.captureStream(30);
  stream.addTrack(dest.stream.getAudioTracks()[0]);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise<void>((resolve, reject) => {
    rec.onstop = () => resolve();
    rec.onerror = () => reject(new Error("The video could not be recorded. Please try again."));
  });

  let hidden = false;
  const onHide = () => { if (document.hidden) hidden = true; };
  document.addEventListener("visibilitychange", onHide);
  try {
    rec.start(1000);
    scheduleMusic(ac, dest, seconds);
    const begin = performance.now();
    await new Promise<void>((resolve) => {
      const tick = () => {
        const t = clamp((performance.now() - begin) / 1000 / seconds);
        draw(ctx, t);
        onProgress(Math.round(t * 100));
        if (t >= 1 || hidden) resolve();
        else requestAnimationFrame(tick);
      };
      tick();
    });
    rec.stop();
    await stopped;
  } finally {
    document.removeEventListener("visibilitychange", onHide);
    stream.getTracks().forEach((tr) => tr.stop());
    void ac.close();
  }
  if (hidden) throw new Error("Recording stopped because you left this tab. Please keep it open and try again.");
  const type = (rec.mimeType || mime || "video/webm").split(";")[0];
  return { blob: new Blob(chunks, { type }), ext: type.includes("mp4") ? "mp4" : "webm" };
}
