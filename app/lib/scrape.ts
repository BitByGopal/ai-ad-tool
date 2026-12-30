import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type SiteData = {
  url: string;
  siteName: string;
  title: string;
  description: string;
  headings: string[];
  text: string;
  themeColor: string;
  logo: string; // data URL, or ""
  images: string[]; // data URLs
};

const MAX_HTML = 2_000_000;
const MAX_IMAGE = 900_000;
const MAX_IMAGES_TOTAL = 2_800_000; // Vercel limits a response to about 4.5 MB
const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
};

export class ScrapeError extends Error {}

function isPrivateIp(ip: string) {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    // Only global IPv6 (2000::/3) is allowed
    return !/^[23]/.test(v);
  }
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0)) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

// Stops people using this server to reach private networks
async function assertPublic(u: URL) {
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new ScrapeError("Only http and https links are supported.");
  }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  let ips: string[];
  try {
    ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((r) => r.address);
  } catch {
    throw new ScrapeError("That website could not be found. Please check the address.");
  }
  if (!ips.length || ips.some(isPrivateIp)) {
    throw new ScrapeError("That address is not a public website.");
  }
}

async function safeFetch(start: string, timeout: number) {
  let current = new URL(start);
  const signal = AbortSignal.timeout(timeout);
  for (let i = 0; i < 6; i++) {
    await assertPublic(current);
    const res = await fetch(current, { headers: HEADERS, redirect: "manual", signal });
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      current = new URL(next, current);
      continue;
    }
    return { res, finalUrl: current.href };
  }
  throw new ScrapeError("That website redirects too many times.");
}

async function readLimited(res: Response, max: number, cut: boolean) {
  const reader = res.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    chunks.push(value);
    if (size > max) {
      await reader.cancel();
      if (!cut) return null;
      break;
    }
  }
  return Buffer.concat(chunks);
}

function decode(s: string) {
  const named: Record<string, string> = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—",
    rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", copy: "©", reg: "®", trade: "™",
  };
  return s
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, h) => fromCode(parseInt(h, 16), m))
    .replace(/&#(\d{1,7});/g, (m, d) => fromCode(Number(d), m))
    .replace(/&([a-z]+);/gi, (m, n) => named[n.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}

function fromCode(n: number, fallback: string) {
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : fallback;
}

function attrs(tag: string) {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

const strip = (s: string) => decode(s.replace(/<[^>]+>/g, " "));

function absolute(src: string | undefined, base: string) {
  if (!src || src.startsWith("data:")) return "";
  try {
    return new URL(src, base).href;
  } catch {
    return "";
  }
}

async function loadImage(url: string, allowSmall: boolean) {
  try {
    const { res } = await safeFetch(url, 6000);
    const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const ok = allowSmall
      ? /^image\/(png|jpeg|webp|svg\+xml|x-icon|vnd\.microsoft\.icon)$/
      : /^image\/(png|jpeg|webp|avif)$/;
    if (!res.ok || !ok.test(type)) return "";
    const buf = await readLimited(res, MAX_IMAGE, false);
    if (!buf || (!allowSmall && buf.length < 8000)) return ""; // skips tiny icons
    return `data:${type};base64,${buf.toString("base64")}`;
  } catch {
    return "";
  }
}

export async function scrapeSite(input: string): Promise<SiteData> {
  let start: URL;
  try {
    start = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    throw new ScrapeError("Please enter a valid website address.");
  }

  let html = "";
  let url = start.href;
  try {
    const { res, finalUrl } = await safeFetch(start.href, 12000);
    url = finalUrl;
    if (!res.ok) throw new ScrapeError(`That website refused to be read (error ${res.status}). Please try another page.`);
    if (!/html/i.test(res.headers.get("content-type") || "html")) {
      throw new ScrapeError("That link is a file, not a web page.");
    }
    html = (await readLimited(res, MAX_HTML, true))!.toString("utf8");
  } catch (err) {
    if (err instanceof ScrapeError) throw err;
    throw new ScrapeError("That website did not respond. Please check the address and try again.");
  }

  const clean = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ");

  const meta: Record<string, string> = {};
  for (const m of clean.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const key = (a.property || a.name || "").toLowerCase();
    if (key && a.content && !meta[key]) meta[key] = a.content;
  }

  const title = meta["og:title"] || strip(clean.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
  const description = meta["og:description"] || meta["description"] || "";
  const headings = [...clean.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/gi)]
    .map((m) => strip(m[1]))
    .filter((h) => h.length > 2 && h.length < 140)
    .slice(0, 12);
  const body = clean.match(/<body\b[^>]*>([\s\S]*)/i)?.[1] ?? clean;
  const text = strip(body.replace(/<(nav|footer|form)\b[\s\S]*?<\/\1>/gi, " ")).slice(0, 5000);

  if ((title + description + text).length < 80) {
    throw new ScrapeError("That page has almost no readable text, so an ad can't be made from it. Please try another page.");
  }

  // Images: the site's own share image first, then the images on the page
  const imgTags = [...clean.matchAll(/<img\b[^>]*>/gi)].map((m) => attrs(m[0]));
  const fromSrcset = (s?: string) => s?.split(/,\s+/).pop()?.trim().split(/\s+/)[0];
  const isLogo = (a: Record<string, string>) => /logo/i.test(`${a.src} ${a.alt} ${a.class} ${a.id}`);
  const candidates = [
    meta["og:image"],
    meta["og:image:secure_url"],
    meta["twitter:image"],
    ...imgTags
      .filter((a) => !isLogo(a) && !(Number(a.width) < 200 && a.width) && !/pixel|sprite|icon|avatar/i.test(a.src || ""))
      .map((a) => fromSrcset(a["data-srcset"] || a.srcset) || a["data-src"] || a["data-lazy-src"] || a.src),
  ].map((s) => absolute(s, url)).filter(Boolean);

  const links = [...clean.matchAll(/<link\b[^>]*>/gi)].map((m) => attrs(m[0]));
  const icon =
    links.find((l) => /apple-touch-icon/i.test(l.rel || ""))?.href ||
    links.find((l) => /\bicon\b/i.test(l.rel || ""))?.href ||
    "/favicon.ico";
  const logoTag = imgTags.find(isLogo);

  const [logoA, logoB, ...loaded] = await Promise.all([
    loadImage(absolute(logoTag?.src || logoTag?.["data-src"], url), true),
    loadImage(absolute(icon, url), true),
    ...[...new Set(candidates)].slice(0, 8).map((u) => loadImage(u, false)),
  ]);

  const images: string[] = [];
  let total = 0;
  for (const img of new Set(loaded)) {
    if (!img || images.length >= 5 || total + img.length > MAX_IMAGES_TOTAL) continue;
    images.push(img);
    total += img.length;
  }

  const color = meta["theme-color"] || "";
  return {
    url,
    siteName: meta["og:site_name"] || "",
    title,
    description,
    headings,
    text,
    themeColor: /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) ? color : "",
    logo: (logoA.length < 600_000 && logoA) || (logoB.length < 600_000 && logoB) || "",
    images,
  };
}
