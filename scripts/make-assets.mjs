#!/usr/bin/env node
// Draws the site's own images with sharp (no external assets): the hero still (public/art/hero-ring.webp), the icons
// (public/favicon.ico, icon.png, apple-icon.png, icon.webp) and the share image (public/opengraph-image.jpg). Prints the
// share image's sha256 prefix for OG_V in src/lib/seo.ts. The icons come from the owner's logo in public/brand:
//   node scripts/make-assets.mjs [--from "<folder with ALLOWRA.png, ALLOWRA.jpg, ALLOWRA_BANNER.jpg>"]
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pub = (f) => join(root, "public", f);
const p = (f) => join(root, f);
mkdirSync(p("public/brand"), { recursive: true });

function rng(seed) {
  let h = seed >>> 0;
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function ringDots(w, h, cx, cy, R, n, seed) {
  const r = rng(seed);
  const out = [];
  const radii = [0.34, 0.5, 0.66, 0.82, 0.97];
  const shares = [0.32, 0.24, 0.18, 0.14, 0.12];
  radii.forEach((base, ring) => {
    const count = Math.round(n * shares[ring]);
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2;
      const lobes = 6 + ring;
      const wob = 0.13 * Math.sin(lobes * a + 7 + ring * 1.7) + 0.045 * Math.sin(3 * a + ring);
      const rr = base * (1 + wob) + (r() - 0.5) * (0.06 + 0.02 * ring);
      const x = cx + Math.cos(a) * rr * R;
      const y = cy + Math.sin(a) * rr * R * 0.9;
      const s = 0.6 + r() * 1.6;
      const o = 0.35 + r() * 0.65;
      out.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${s.toFixed(2)}" height="${s.toFixed(2)}" fill="#ccff00" fill-opacity="${o.toFixed(2)}"/>`);
    }
  });
  return out.join("");
}

// hero still: 1600x1000, ring centred
const hero = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><rect width="1600" height="1000" fill="#000"/>${ringDots(1600, 1000, 800, 500, 430, 9000, 7)}</svg>`;
await sharp(Buffer.from(hero)).webp({ quality: 78 }).toFile(pub("art/hero-ring.webp"));

// With --from "<folder>", the owner's originals (never edited) are converted into public/brand first.
const fromIdx = process.argv.indexOf("--from");
if (fromIdx > 0) {
  const src = process.argv[fromIdx + 1];
  await sharp(`${src}/ALLOWRA.png`).ensureAlpha().trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 }).resize({ height: 512 }).webp({ quality: 92, alphaQuality: 100 }).toFile(p("public/brand/allowra-mark.webp"));
  await sharp(`${src}/ALLOWRA.jpg`).resize(1024, 1024).webp({ quality: 90 }).toFile(p("public/brand/allowra-logo.webp"));
  await sharp(`${src}/ALLOWRA_BANNER.jpg`).resize(1500, 500).webp({ quality: 86 }).toFile(p("public/brand/allowra-banner.webp"));
}
// App icons and favicon from the owner's logo tile, cropped towards the mark so it still reads at 16 px.
const logoTile = readFileSync(p("public/brand/allowra-logo.webp"));
const tileSide = (await sharp(logoTile).metadata()).width;
const crop = (keep) => {
  const side = Math.round(tileSide * keep);
  const off = Math.round((tileSide - side) / 2);
  return sharp(logoTile).extract({ left: off, top: off, width: side, height: side });
};
await crop(0.78).resize(192, 192).png().toFile(pub("icon.png"));
await crop(0.78).resize(180, 180).png().toFile(pub("apple-icon.png"));
await crop(0.78).resize(512, 512).webp({ quality: 90 }).toFile(pub("icon.webp"));
const sizes = [16, 32, 48];
const icoSrc = await crop(0.72).png().toBuffer();
const pngs = await Promise.all(sizes.map((s) => sharp(icoSrc).resize(s, s, { kernel: "lanczos3" }).ensureAlpha().png().toBuffer()));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(0, 0);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => {
  const o = 6 + 16 * i;
  head.writeUInt8(s, o);
  head.writeUInt8(s, o + 1);
  head.writeUInt16LE(1, o + 4);
  head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(pngs[i].length, o + 8);
  head.writeUInt32LE(offset, o + 12);
  offset += pngs[i].length;
});
writeFileSync(pub("favicon.ico"), Buffer.concat([head, ...pngs]));

// share image 1200x630: black, ring right, wordmark + line left
const fontCss = `@font-face{font-family:G;src:url(data:font/woff2;base64,${readFileSync(join(root, "src/fonts/geist-variable.woff2")).toString("base64")})}`;
const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><style>${fontCss}</style><rect width="1200" height="630" fill="#000"/>${ringDots(1200, 630, 900, 315, 270, 5200, 11)}
<text x="112" y="120" font-family="G, sans-serif" font-size="30" font-weight="700" fill="#fff" letter-spacing="-0.5">ALLOWRA</text>
<text x="64" y="300" font-family="G, sans-serif" font-size="64" font-weight="300" fill="#fff" letter-spacing="-2.5">Open approvals,</text>
<text x="64" y="370" font-family="G, sans-serif" font-size="64" font-weight="300" fill="#fff" letter-spacing="-2.5">counted per spender.</text>
<rect x="64" y="440" width="520" height="1" fill="#fff" fill-opacity="0.6"/>
<text x="64" y="480" font-family="G, sans-serif" font-size="22" fill="#fff" fill-opacity="0.8">Robinhood Chain · stock tokens, USDG, WETH, Permit2</text></svg>`;
const ogMark = await sharp(p("public/brand/allowra-mark.webp")).resize(38, 38, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
const ogBuf = await sharp(Buffer.from(og)).composite([{ input: ogMark, left: 64, top: 91 }]).jpeg({ quality: 86 }).toBuffer();
writeFileSync(pub("opengraph-image.jpg"), ogBuf);
console.log("OG_V", createHash("sha256").update(ogBuf).digest("hex").slice(0, 8));
