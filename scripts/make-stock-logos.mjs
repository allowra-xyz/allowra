/* Builds the round logo tiles for the official stock tokens the site lists.
 *
 *   node scripts/make-stock-logos.mjs [--force]
 *
 * The marks are company trademarks, used only to label the token that tracks
 * them. Sources are public logo endpoints; neither needs a key.
 *
 *   1. Financial Modeling Prep: transparent PNG in full brand colour (default).
 *   2. Parqet: light paths over a black rect. Used when the FMP mark is too
 *      dark to read on the site's near-black coins, or when FMP has nothing.
 *
 * Padding is baked into each tile so a coin is just a square image clipped to
 * a circle.
 */
import sharp from "sharp";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const OUT = new URL("../public/stocks/", import.meta.url);
const SIZE = 128;
const INK = 0.64;
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

/* Checked by eye on the site's dark coins (Sep 2026). FMP serves the wrong
 * company for FLY and a photo for TSEM, so those come from Companies Market
 * Cap. Marks that stay dark on every source sit on a light disc instead. */
const CMC = new Set(["TSEM", "FLY", "SPCX"]);
const ON_LIGHT = new Set(["TSEM", "FLY", "SPCX", "COHR", "GLXY", "OUST", "RKLB", "RCAT", "INFQ"]);
/* FMP bakes an opaque white card behind these; Parqet ships a clean mark. */
const PARQET = new Set(["AAPL", "AMZN", "SPY", "PLTR", "INTC"]);
const cmc = (t) => `https://companiesmarketcap.com/img/company-logos/256/${t}.webp`;
const fmp = (t) => `https://financialmodelingprep.com/image-stock/${t}.png`;
const parqet = (t) => `https://assets.parqet.com/logos/symbol/${t}`;

// Tickers of the official stock tokens in the index snapshot. A tile that is already in public/stocks is kept (pass --force to
// fetch it again), so a rerun only fetches the tickers that are new.
const universe = JSON.parse(gunzipSync(await readFile(new URL("../data/universe.json.gz", import.meta.url))).toString("utf8"));
const TICKERS = [...new Set(universe.officials.map((o) => o.symbol))].sort();
const FORCE = process.argv.includes("--force");

async function grab(url) {
  const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 200) throw new Error("empty");
  return buf;
}

/** Mean luminance of the visible pixels, and the share of pixels that are opaque. */
async function measure(buf) {
  const { data, info } = await sharp(buf, { density: 384 }).ensureAlpha().resize(64, 64, { fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
  let lum = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i + 3] > 128) {
      lum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      n++;
    }
  }
  return { lum: n ? lum / n : 0, opaque: n / (info.width * info.height) };
}

async function fromParqet(ticker) {
  const svg = (await grab(parqet(ticker))).toString("utf8");
  if (!svg.includes("<svg")) throw new Error("not svg");
  return Buffer.from(svg.replace(/<rect\b[^>]*fill="black"[^>]*\/>/i, ""), "utf8");
}

async function source(ticker) {
  if (CMC.has(ticker)) return { buf: await grab(cmc(ticker)), from: "cmc" };
  if (PARQET.has(ticker)) return { buf: await fromParqet(ticker), from: "parqet" };
  try {
    const png = await grab(fmp(ticker));
    const m = await measure(png);
    // A mark that fills its whole square with light is a baked card: put the
    // coin itself in the card's colour so the edge disappears.
    if (m.opaque > 0.8 && m.lum > 180) return { buf: png, from: "fmp", light: true };
    if (m.lum >= 60) return { buf: png, from: "fmp" };
    try {
      return { buf: await fromParqet(ticker), from: "parqet" };
    } catch {
      return { buf: png, from: "fmp-dark" };
    }
  } catch {
    return { buf: await fromParqet(ticker), from: "parqet" };
  }
}

await mkdir(OUT, { recursive: true });
const made = [];
for (const ticker of TICKERS) {
  const file = new URL(`${ticker.toLowerCase()}.webp`, OUT);
  if (!FORCE && (await access(file).then(() => true, () => false))) {
    made.push(ticker);
    continue;
  }
  try {
    const { buf, from, light } = await source(ticker);
    const trimmed = await sharp(buf, { density: 384 }).ensureAlpha().trim({ threshold: 1 }).toBuffer();
    const ink = Math.round(SIZE * INK);
    const mark = await sharp(trimmed).resize(ink, ink, { fit: "inside", background: { r: 0, g: 0, b: 0, alpha: 0 } }).toBuffer();
    const { width, height } = await sharp(mark).metadata();
    const disc = Buffer.from(`<svg width="${SIZE}" height="${SIZE}"><circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${SIZE / 2}" fill="#ffffff"/></svg>`);
    const layers = ON_LIGHT.has(ticker) || light ? [{ input: disc, left: 0, top: 0 }] : [];
    const tile = await sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([...layers, { input: mark, left: Math.round((SIZE - width) / 2), top: Math.round((SIZE - height) / 2) }])
      .webp({ quality: 90, effort: 6 })
      .toBuffer();
    await writeFile(new URL(`${ticker.toLowerCase()}.webp`, OUT), tile);
    made.push(ticker);
    console.log(`${ticker.padEnd(6)} ${from}${light ? " (light coin)" : ""}`);
  } catch (e) {
    console.log(`${ticker.padEnd(6)} skipped (${e.message})`);
  }
}

const body = `// Generated by scripts/make-stock-logos.mjs. Do not edit by hand.
//
// Tickers with a tile in public/stocks. Company trademarks, shown only to
// label the token that tracks them.

export const STOCK_LOGOS = new Set<string>(${JSON.stringify(made)});

export const stockLogo = (symbol: string): string | null =>
  STOCK_LOGOS.has(symbol) ? \`/stocks/\${symbol.toLowerCase()}.webp\` : null;
`;
await writeFile(fileURLToPath(new URL("../src/config/stock-logos.generated.ts", import.meta.url)), body);
console.log(`\n${made.length} of ${TICKERS.length} tiles written`);
