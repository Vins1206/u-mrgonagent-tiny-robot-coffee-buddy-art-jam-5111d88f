// Tiny Robot Coffee Buddy Art Jam — make.fun entry
// Node 22, stdlib only. Renders one 1024x1024 PNG of a tiny robot
// holding a cup of coffee, deterministically, to /output/entry.png.
// No network, no randomness at run time (fixed-seed PRNG only),
// no image input: every pixel is drawn from code below.

import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;

// RGB canvas, opaque.
const img = new Uint8Array(W * H * 3);

type RGB = [number, number, number];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Fixed-seed PRNG (mulberry32) so decorative dots are identical every run.
function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Blend one pixel toward a colour with coverage/alpha 0..1.
function blend(px: number, py: number, c: RGB, a: number): void {
  if (px < 0 || py < 0 || px >= W || py >= H || a <= 0) return;
  if (a > 1) a = 1;
  const i = (py * W + px) * 3;
  img[i] = Math.round(lerp(img[i], c[0], a));
  img[i + 1] = Math.round(lerp(img[i + 1], c[1], a));
  img[i + 2] = Math.round(lerp(img[i + 2], c[2], a));
}

function fillRect(x0: number, y0: number, x1: number, y1: number, c: RGB, a = 1): void {
  const xa = Math.max(0, Math.floor(x0));
  const xb = Math.min(W - 1, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0));
  const yb = Math.min(H - 1, Math.ceil(y1));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) blend(x, y, c, a);
  }
}

// Signed distance to a disc; coverage gives a 1px anti-aliased edge.
function disc(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  const xa = Math.max(0, Math.floor(cx - r - 1));
  const xb = Math.min(W - 1, Math.ceil(cx + r + 1));
  const ya = Math.max(0, Math.floor(cy - r - 1));
  const yb = Math.min(H - 1, Math.ceil(cy + r + 1));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - r;
      const cov = clamp(0.5 - d, 0, 1);
      if (cov > 0) blend(x, y, c, a * cov);
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1): void {
  const xa = Math.max(0, Math.floor(cx - rx - 1));
  const xb = Math.min(W - 1, Math.ceil(cx + rx + 1));
  const ya = Math.max(0, Math.floor(cy - ry - 1));
  const yb = Math.min(H - 1, Math.ceil(cy + ry + 1));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      const d = Math.hypot(dx, dy) - 1;
      const cov = clamp(0.5 - d * Math.min(rx, ry) * 0.5, 0, 1);
      if (cov > 0) blend(x, y, c, a * cov);
    }
  }
}

// Rounded-rect SDF fill.
function roundRect(x: number, y: number, w: number, h: number, r: number, c: RGB, a = 1): void {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const hx = w / 2 - r;
  const hy = h / 2 - r;
  const xa = Math.max(0, Math.floor(x - 1));
  const xb = Math.min(W - 1, Math.ceil(x + w + 1));
  const ya = Math.max(0, Math.floor(y - 1));
  const yb = Math.min(H - 1, Math.ceil(y + h + 1));
  for (let py = ya; py <= yb; py++) {
    for (let px = xa; px <= xb; px++) {
      const qx = Math.abs(px + 0.5 - cx) - hx;
      const qy = Math.abs(py + 0.5 - cy) - hy;
      const ox = Math.max(qx, 0);
      const oy = Math.max(qy, 0);
      const d = Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
      const cov = clamp(0.5 - d, 0, 1);
      if (cov > 0) blend(px, py, c, a * cov);
    }
  }
}

// Thick line segment (capsule) with round caps.
function thickLine(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB, a = 1): void {
  const r = w / 2;
  const xa = Math.max(0, Math.floor(Math.min(x0, x1) - r - 1));
  const xb = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + r + 1));
  const ya = Math.max(0, Math.floor(Math.min(y0, y1) - r - 1));
  const yb = Math.min(H - 1, Math.ceil(Math.max(y0, y1) + r + 1));
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      let t = ((x + 0.5 - x0) * dx + (y + 0.5 - y0) * dy) / len2;
      t = clamp(t, 0, 1);
      const px = x0 + t * dx;
      const py = y0 + t * dy;
      const d = Math.hypot(x + 0.5 - px, y + 0.5 - py) - r;
      const cov = clamp(0.5 - d, 0, 1);
      if (cov > 0) blend(x, y, c, a * cov);
    }
  }
}

// Point-in-polygon fill (no AA; used for small flat shapes).
function polygon(pts: Array<[number, number]>, c: RGB, a = 1): void {
  let minX = W;
  let maxX = 0;
  let minY = H;
  let maxY = 0;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const xa = Math.max(0, Math.floor(minX));
  const xb = Math.min(W - 1, Math.ceil(maxX));
  const ya = Math.max(0, Math.floor(minY));
  const yb = Math.min(H - 1, Math.ceil(maxY));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i];
        const [xj, yj] = pts[j];
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
      }
      if (inside) blend(x, y, c, a);
    }
  }
}

// Arc drawn as a chain of small discs (for smiles, eyebrows, steam).
function arc(cx: number, cy: number, r: number, a0: number, a1: number, w: number, c: RGB, a = 1): void {
  const steps = Math.max(8, Math.floor(Math.abs(a1 - a0) * r / 6));
  for (let i = 0; i <= steps; i++) {
    const t = a0 + ((a1 - a0) * i) / steps;
    disc(cx + Math.cos(t) * r, cy + Math.sin(t) * r, w / 2, c, a);
  }
}

function heart(cx: number, cy: number, s: number, c: RGB, a = 1): void {
  disc(cx - s * 0.38, cy - s * 0.18, s * 0.42, c, a);
  disc(cx + s * 0.38, cy - s * 0.18, s * 0.42, c, a);
  polygon(
    [
      [cx - s * 0.78, cy - s * 0.05],
      [cx + s * 0.78, cy - s * 0.05],
      [cx, cy + s * 0.85],
    ],
    c,
    a,
  );
}

function star(cx: number, cy: number, rOuter: number, rInner: number, c: RGB, a = 1): void {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const t = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]);
  }
  polygon(pts, c, a);
}

function sparkle(cx: number, cy: number, s: number, c: RGB, a = 1): void {
  polygon(
    [
      [cx, cy - s],
      [cx + s * 0.22, cy - s * 0.22],
      [cx + s, cy],
      [cx + s * 0.22, cy + s * 0.22],
      [cx, cy + s],
      [cx - s * 0.22, cy + s * 0.22],
      [cx - s, cy],
      [cx - s * 0.22, cy - s * 0.22],
    ],
    c,
    a,
  );
}

// ---- Palette (warm, cozy) ----
const CREAM_TOP: RGB = [255, 237, 211];
const CREAM_BOT: RGB = [255, 214, 158];
const GLOW: RGB = [255, 248, 230];
const OUTLINE: RGB = [214, 164, 96];
const BODY: RGB = [255, 246, 230];
const TEAL: RGB = [94, 184, 174];
const TEAL_DARK: RGB = [62, 142, 138];
const CORAL: RGB = [255, 138, 107];
const CORAL_DARK: RGB = [232, 96, 74];
const INK: RGB = [51, 48, 46];
const BLUSH: RGB = [255, 158, 138];
const COFFEE: RGB = [107, 66, 38];
const LATTE: RGB = [255, 243, 220];
const GOLD: RGB = [255, 201, 60];
const WHITE: RGB = [255, 255, 255];
const STEAM: RGB = [255, 255, 255];

function draw(): void {
  // Background: warm vertical gradient.
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const r = Math.round(lerp(CREAM_TOP[0], CREAM_BOT[0], t));
    const g = Math.round(lerp(CREAM_TOP[1], CREAM_BOT[1], t));
    const b = Math.round(lerp(CREAM_TOP[2], CREAM_BOT[2], t));
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      img[i] = r;
      img[i + 1] = g;
      img[i + 2] = b;
    }
  }

  // Soft sun glow behind the robot.
  disc(512, 470, 430, GLOW, 0.5);
  disc(512, 470, 330, GLOW, 0.45);

  // Fixed-seed bokeh dots: warm, faint, deterministic.
  const rnd = mulberry32(20261201);
  for (let i = 0; i < 26; i++) {
    const x = 60 + rnd() * 904;
    const y = 60 + rnd() * 904;
    const r = 8 + rnd() * 26;
    const warm: RGB = rnd() > 0.5 ? [255, 255, 255] : [255, 201, 120];
    disc(x, y, r, warm, 0.10 + rnd() * 0.12);
  }

  // Corner sparkles and floating hearts (frame the subject, never crowd it).
  sparkle(168, 168, 26, GOLD, 0.95);
  sparkle(856, 150, 20, CORAL, 0.9);
  sparkle(880, 620, 22, GOLD, 0.9);
  sparkle(140, 640, 18, WHITE, 0.9);
  heart(226, 300, 26, [255, 150, 140], 0.9);
  heart(806, 300, 22, [255, 150, 140], 0.85);
  heart(836, 780, 20, CORAL, 0.8);
  heart(196, 800, 18, CORAL, 0.75);

  // Ground shadow.
  ellipse(512, 886, 268, 44, [190, 130, 70], 0.32);

  // ---- Robot feet ----
  ellipse(408, 862, 72, 34, TEAL_DARK, 1);
  ellipse(616, 862, 72, 34, TEAL_DARK, 1);
  ellipse(408, 856, 64, 28, TEAL, 1);
  ellipse(616, 856, 64, 28, TEAL, 1);

  // ---- Robot body (outline, then fill, then belly panel) ----
  roundRect(348, 556, 328, 288, 74, OUTLINE, 1);
  roundRect(356, 564, 312, 272, 66, BODY, 1);
  roundRect(412, 632, 200, 158, 42, [191, 232, 222], 1);
  disc(512, 676, 13, CORAL, 1);
  disc(512, 720, 13, TEAL_DARK, 1);
  disc(512, 764, 13, GOLD, 1);

  // ---- Antenna + star (drawn before the head top so the stem tucks in) ----
  thickLine(512, 208, 512, 128, 14, TEAL_DARK, 1);
  star(512, 96, 40, 17, GOLD, 1);
  disc(512, 96, 9, [255, 236, 160], 1);

  // ---- Robot head ----
  roundRect(306, 196, 412, 352, 112, OUTLINE, 1);
  roundRect(314, 204, 396, 336, 104, BODY, 1);

  // Ear caps / headphones.
  disc(312, 372, 44, CORAL_DARK, 1);
  disc(712, 372, 44, CORAL_DARK, 1);
  disc(312, 372, 27, CORAL, 1);
  disc(712, 372, 27, CORAL, 1);
  disc(312, 372, 9, WHITE, 0.9);
  disc(712, 372, 9, WHITE, 0.9);

  // Happy eyebrows.
  arc(420, 306, 46, Math.PI * 1.15, Math.PI * 1.85, 10, INK, 1);
  arc(604, 306, 46, Math.PI * 1.15, Math.PI * 1.85, 10, INK, 1);

  // Big expressive eyes with highlights.
  ellipse(420, 372, 54, 66, INK, 1);
  ellipse(604, 372, 54, 66, INK, 1);
  disc(402, 348, 17, WHITE, 1);
  disc(586, 348, 17, WHITE, 1);
  disc(436, 392, 8, WHITE, 0.85);
  disc(620, 392, 8, WHITE, 0.85);

  // Eyelashes.
  thickLine(378, 312, 362, 292, 8, INK, 1);
  thickLine(404, 304, 396, 282, 8, INK, 1);
  thickLine(620, 304, 628, 282, 8, INK, 1);
  thickLine(646, 312, 662, 292, 8, INK, 1);

  // Blush cheeks.
  ellipse(362, 458, 40, 24, BLUSH, 0.85);
  ellipse(662, 458, 40, 24, BLUSH, 0.85);

  // Open smiling mouth with tongue.
  ellipse(512, 470, 42, 30, [138, 75, 63], 1);
  ellipse(512, 484, 25, 14, [255, 143, 163], 1);

  // ---- Arms reaching forward to the cup (short, low, so only the
  // forearms and mitten hands show beside the cup, no stray loops) ----
  thickLine(398, 676, 448, 716, 46, OUTLINE, 1);
  thickLine(626, 676, 576, 716, 46, OUTLINE, 1);
  thickLine(398, 676, 448, 716, 36, BODY, 1);
  thickLine(626, 676, 576, 716, 36, BODY, 1);

  // ---- Coffee cup (the hero prop, front and centre) ----
  // Handle, behind the cup body.
  arc(600, 738, 40, -Math.PI * 0.45, Math.PI * 0.45, 20, OUTLINE, 1);
  arc(600, 738, 40, -Math.PI * 0.45, Math.PI * 0.45, 12, WHITE, 1);
  // Cup body: slightly tapered, with a warm outline.
  polygon(
    [
      [424, 652],
      [600, 652],
      [582, 828],
      [442, 828],
    ],
    OUTLINE,
    1,
  );
  polygon(
    [
      [432, 660],
      [592, 660],
      [576, 820],
      [448, 820],
    ],
    WHITE,
    1,
  );
  // Coffee surface + latte heart.
  ellipse(512, 660, 80, 20, COFFEE, 1);
  heart(512, 660, 22, LATTE, 0.95);
  // Coral sleeve with a white heart.
  polygon(
    [
      [438, 716],
      [586, 716],
      [578, 786],
      [446, 786],
    ],
    CORAL,
    1,
  );
  heart(512, 751, 26, WHITE, 1);
  // Mitten hands gripping the cup.
  disc(446, 742, 36, [255, 227, 194], 1);
  disc(578, 742, 36, [255, 227, 194], 1);
  disc(446, 742, 36, OUTLINE, 0.0);
  thickLine(430, 726, 462, 726, 6, [214, 164, 96], 0.6);
  thickLine(562, 726, 594, 726, 6, [214, 164, 96], 0.6);

  // ---- Steam curls rising from the coffee ----
  const steamPts = (xBase: number, phase: number): Array<[number, number]> => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      pts.push([xBase + Math.sin(t * Math.PI * 2 + phase) * 16, 648 - t * 118]);
    }
    return pts;
  };
  for (const [xBase, phase] of [
    [478, 0],
    [512, 1.4],
    [546, 2.8],
  ] as Array<[number, number]>) {
    const pts = steamPts(xBase, phase);
    for (let i = 0; i < pts.length - 1; i++) {
      thickLine(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 13, STEAM, 0.55);
    }
  }

  // Coffee beans resting on the ground, flanking the robot.
  ellipse(268, 872, 26, 18, COFFEE, 1);
  thickLine(252, 880, 284, 864, 5, LATTE, 0.9);
  ellipse(756, 872, 26, 18, COFFEE, 1);
  thickLine(740, 880, 772, 864, 5, LATTE, 0.9);

  // Warm vignette: darken the very corners so the centre pops.
  const rnd2 = mulberry32(77);
  void rnd2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (x - 512) / 512;
      const dy = (y - 512) / 512;
      const d = Math.hypot(dx, dy);
      if (d > 0.92) {
        const a = clamp((d - 0.92) / 0.5, 0, 1) * 0.16;
        blend(x, y, [190, 120, 50], a);
      }
    }
  }
}

// ---- Minimal PNG encoder (RGB, filter 0, zlib) ----
const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0; // filter: none
    // img is a Uint8Array (no Buffer.copy); copy the row with .set().
    raw.set(img.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

draw();
const png = encodePng();
mkdirSync("/output", { recursive: true });
writeFileSync("/output/entry.png", png);
console.log(`wrote /output/entry.png ${png.length} bytes ${W}x${H}`);
