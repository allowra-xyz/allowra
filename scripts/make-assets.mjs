#!/usr/bin/env node
// Draws the site's own images with sharp (no external assets): the hero still (public/art/hero-ring.webp), the icons
// (public/favicon.ico, icon.png, apple-icon.png, icon.webp) and the share image (public/opengraph-image.jpg). Prints the
// share image's sha256 prefix for OG_V in src/lib/seo.ts. When the owner's logo arrives, referensi/tools/apply-owner-assets.mjs
// replaces the icons.
import { createHash } from "node:crypto";
import { writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pub = (f) => join(root, "public", f);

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

// mark: twelve dots on a ring, one larger in green, centre dot
function markSvg(size, bg = "#000") {
  const c = size / 2;
  const R = size * 0.34;
  let dots = "";
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const big = i === 0;
    dots += `<circle cx="${(c + Math.cos(a) * R).toFixed(2)}" cy="${(c + Math.sin(a) * R).toFixed(2)}" r="${(size * (big ? 0.1 : 0.056)).toFixed(2)}" fill="${big ? "#ccff00" : "#fff"}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${size * 0.18}" fill="${bg}"/>${dots}<circle cx="${c}" cy="${c}" r="${size * 0.085}" fill="#fff"/></svg>`;
}
await sharp(Buffer.from(markSvg(192))).png().toFile(pub("icon.png"));
await sharp(Buffer.from(markSvg(180))).png().toFile(pub("apple-icon.png"));
await sharp(Buffer.from(markSvg(512))).webp({ quality: 90 }).toFile(pub("icon.webp"));
// favicon.ico with one 48x48 PNG inside
const png48 = await sharp(Buffer.from(markSvg(48))).png().toBuffer();
const ico = Buffer.alloc(6 + 16);
ico.writeUInt16LE(0, 0);
ico.writeUInt16LE(1, 2);
ico.writeUInt16LE(1, 4);
ico.writeUInt8(48, 6);
ico.writeUInt8(48, 7);
ico.writeUInt8(0, 8);
ico.writeUInt8(0, 9);
ico.writeUInt16LE(1, 10);
ico.writeUInt16LE(32, 12);
ico.writeUInt32LE(png48.length, 14);
ico.writeUInt32LE(22, 18);
writeFileSync(pub("favicon.ico"), Buffer.concat([ico, png48]));

// share image 1200x630: black, ring right, wordmark + line left
const fontCss = `@font-face{font-family:G;src:url(data:font/woff2;base64,${readFileSync(join(root, "src/fonts/geist-variable.woff2")).toString("base64")})}`;
const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><style>${fontCss}</style><rect width="1200" height="630" fill="#000"/>${ringDots(1200, 630, 900, 315, 270, 5200, 11)}
<text x="64" y="120" font-family="G, sans-serif" font-size="30" font-weight="700" fill="#fff" letter-spacing="-0.5">ALLOWRA</text>
<text x="64" y="300" font-family="G, sans-serif" font-size="64" font-weight="300" fill="#fff" letter-spacing="-2.5">Open approvals,</text>
<text x="64" y="370" font-family="G, sans-serif" font-size="64" font-weight="300" fill="#fff" letter-spacing="-2.5">counted per spender.</text>
<rect x="64" y="440" width="520" height="1" fill="#fff" fill-opacity="0.6"/>
<text x="64" y="480" font-family="G, sans-serif" font-size="22" fill="#fff" fill-opacity="0.8">Robinhood Chain · stock tokens, USDG, WETH, Permit2</text></svg>`;
const ogBuf = await sharp(Buffer.from(og)).jpeg({ quality: 86 }).toBuffer();
writeFileSync(pub("opengraph-image.jpg"), ogBuf);
console.log("OG_V", createHash("sha256").update(ogBuf).digest("hex").slice(0, 8));
