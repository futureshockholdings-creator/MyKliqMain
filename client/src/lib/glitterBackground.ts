/**
 * Builds a static, color-led glitter texture suitable for inline element or
 * document-root background styles. The SVG is generated deterministically and
 * cached with a small LRU bound so live color-picker changes stay inexpensive.
 */

export interface GlitterBackground {
  backgroundColor: string;
  backgroundImage: string;
  backgroundSize: string;
  backgroundRepeat: string;
  backgroundPosition: string;
}

const FALLBACK_COLOR = "#392044";
const CACHE_LIMIT = 24;
const textureCache = new Map<string, GlitterBackground>();

function normalizeColor(color?: string | null): string {
  if (typeof color !== "string") return FALLBACK_COLOR;

  const value = color.trim();
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (!match) return FALLBACK_COLOR;

  const hex = match[1];
  if (hex.length === 3) {
    return `#${hex.split("").map((digit) => digit + digit).join("").toLowerCase()}`;
  }
  return `#${hex.toLowerCase()}`;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function colorSeed(hex: string): number {
  return Number.parseInt(hex.slice(1), 16) ^ 0x9e3779b9;
}

function makeTexture(color: string): GlitterBackground {
  const random = seededRandom(colorSeed(color));
  const flecks: string[] = [];

  // Hundreds of tiny, irregular reflective fragments create a foil-like
  // surface. A minority are shaded facets, so even pale base colors retain
  // their identity while the highlights remain crisp.
  for (let index = 0; index < 560; index += 1) {
    const x = (random() * 512).toFixed(1);
    const y = (random() * 512).toFixed(1);
    const shape = random();
    const lightFacet = random() > 0.24;
    const tone = lightFacet
      ? (random() > 0.82 ? "#fff0fb" : "#fff9e9")
      : "#25142a";
    const opacity = lightFacet
      ? (0.34 + random() * 0.58).toFixed(2)
      : (0.18 + random() * 0.2).toFixed(2);

    if (shape < 0.32) {
      const radius = (0.45 + random() * 1.15).toFixed(2);
      flecks.push(`<circle cx="${x}" cy="${y}" r="${radius}" fill="${tone}" opacity="${opacity}"/>`);
    } else {
      const width = 0.7 + random() * 2.2;
      const height = 0.8 + random() * 2.8;
      const skew = (random() - 0.5) * width * 0.9;
      const points = [
        `${(Number(x) - width / 2).toFixed(1)},${(Number(y) - height * 0.36).toFixed(1)}`,
        `${(Number(x) + skew).toFixed(1)},${(Number(y) - height / 2).toFixed(1)}`,
        `${(Number(x) + width / 2).toFixed(1)},${(Number(y) + height * 0.28).toFixed(1)}`,
        `${(Number(x) - skew * 0.5).toFixed(1)},${(Number(y) + height / 2).toFixed(1)}`,
      ].join(" ");
      flecks.push(`<polygon points="${points}" fill="${tone}" opacity="${opacity}"/>`);
    }
  }

  // Brighter little foil concentrations interrupt the fine grain with
  // clustered reflections rather than an evenly spaced starfield.
  for (let cluster = 0; cluster < 18; cluster += 1) {
    const centerX = random() * 512;
    const centerY = random() * 512;
    const pieces = 3 + Math.floor(random() * 4);
    for (let piece = 0; piece < pieces; piece += 1) {
      const x = (centerX + (random() - 0.5) * 22).toFixed(1);
      const y = (centerY + (random() - 0.5) * 22).toFixed(1);
      const radius = (0.75 + random() * 1.4).toFixed(2);
      const opacity = (0.7 + random() * 0.3).toFixed(2);
      flecks.push(`<circle cx="${x}" cy="${y}" r="${radius}" fill="#fffdf4" opacity="${opacity}"/>`);
    }
  }

  // Crisp, larger four-point reflections give the texture unmistakable
  // sparkle without motion or a regular repeating constellation.
  const stars: string[] = [];
  for (let index = 0; index < 22; index += 1) {
    const x = (random() * 512).toFixed(1);
    const y = (random() * 512).toFixed(1);
    const radius = (2.8 + random() * 4.1).toFixed(1);
    const opacity = (0.68 + random() * 0.3).toFixed(2);
    const arm = (Number(radius) * 2.9).toFixed(1);
    const waist = (Number(radius) * 0.24).toFixed(1);
    stars.push(
      `<g transform="translate(${x} ${y})" opacity="${opacity}">` +
        `<path d="M0-${arm} Q${waist}-${waist} ${arm} 0 Q${waist} ${waist} 0 ${arm} Q-${waist} ${waist} -${arm} 0 Q-${waist}-${waist} 0-${arm} Z" fill="#fffaf4"/>` +
        `<path d="M0-${arm} L0 ${arm} M-${arm} 0 L${arm} 0" stroke="#fffaf4" stroke-width=".65"/>` +
        `<circle r="${(Number(radius) * 0.42).toFixed(1)}" fill="#ffffff"/>` +
      `</g>`,
    );
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">` +
      `<defs>` +
        `<radialGradient id="veil" cx="48%" cy="42%" r="76%">` +
          `<stop offset="0" stop-color="#fff6ff" stop-opacity=".14"/>` +
          `<stop offset=".62" stop-color="#ffd8ee" stop-opacity=".035"/>` +
          `<stop offset="1" stop-color="#160b20" stop-opacity=".24"/>` +
        `</radialGradient>` +
        `<filter id="grain" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">` +
          `<feTurbulence type="fractalNoise" baseFrequency=".78" numOctaves="2" seed="${colorSeed(color) & 65535}" stitchTiles="stitch"/>` +
          `<feColorMatrix type="saturate" values="0" result="mono"/>` +
          `<feComponentTransfer>` +
            `<feFuncR type="discrete" tableValues=".12 .12 .12 .12 .2 .9 .98 .98 .98 .98"/>` +
            `<feFuncG type="discrete" tableValues=".12 .12 .12 .12 .2 .9 .98 .98 .98 .98"/>` +
            `<feFuncB type="discrete" tableValues=".12 .12 .12 .12 .2 .9 .98 .98 .98 .98"/>` +
          `</feComponentTransfer>` +
        `</filter>` +
        `<linearGradient id="glint" x1="0" y1="0" x2="1" y2="1">` +
          `<stop stop-color="#fff" stop-opacity=".72"/>` +
          `<stop offset=".48" stop-color="#fff5dd" stop-opacity=".08"/>` +
          `<stop offset="1" stop-color="#fff" stop-opacity="0"/>` +
        `</linearGradient>` +
      `</defs>` +
      `<rect width="512" height="512" fill="url(#veil)"/>` +
      `<rect width="512" height="512" filter="url(#grain)" opacity=".28"/>` +
      `<path d="M0 94 Q128 26 255 88 T512 72 M-30 364 Q108 295 249 361 T542 333" fill="none" stroke="url(#glint)" stroke-width="34" opacity=".32"/>` +
      `<g>${flecks.join("")}</g>` +
      `<g>${stars.join("")}</g>` +
    `</svg>`;

  const encodedSvg = encodeURIComponent(svg)
    .replace(/'/g, "%27")
    .replace(/"/g, "%22");

  return {
    backgroundColor: color,
    backgroundImage:
      `radial-gradient(ellipse at 18% 12%, rgba(255, 223, 247, 0.19), transparent 40%), ` +
      `radial-gradient(ellipse at 82% 88%, rgba(255, 244, 220, 0.12), transparent 38%), ` +
      `url("data:image/svg+xml,${encodedSvg}")`,
    backgroundSize: "auto, auto, 512px 512px",
    backgroundRepeat: "no-repeat, no-repeat, repeat",
    backgroundPosition: "top left, bottom right, center",
  };
}

export function getGlitterBackground(color?: string | null): GlitterBackground {
  const normalized = normalizeColor(color);
  const cached = textureCache.get(normalized);
  if (cached) {
    textureCache.delete(normalized);
    textureCache.set(normalized, cached);
    return cached;
  }

  const texture = makeTexture(normalized);
  textureCache.set(normalized, texture);
  if (textureCache.size > CACHE_LIMIT) {
    const oldestColor = textureCache.keys().next().value;
    if (oldestColor) textureCache.delete(oldestColor);
  }
  return texture;
}
