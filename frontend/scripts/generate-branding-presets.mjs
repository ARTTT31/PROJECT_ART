#!/usr/bin/env node
/**
 * Generates `src/lib/brandingPresets.ts` with modern gradient Apple-style
 * geometric app icons (512×512 PNG data URLs, safe for both upload endpoints
 * and PWA launcher slots).
 *
 * Run with: node scripts/generate-branding-presets.mjs
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const SIZE = 512;
const SAMPLES = 2; // 2×2 supersampling + SDF feathering for razor-sharp edges

// ── minimal PNG encoder (indexed 256-colour with Up filter) ──────────────────
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodeIndexedPng(width, height, indices, palette) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 3; // colour type: indexed
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  const plte = Buffer.alloc(palette.length * 3);
  palette.forEach(([r, g, b], index) => {
    plte[index * 3] = r;
    plte[index * 3 + 1] = g;
    plte[index * 3 + 2] = b;
  });

  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width + 1);
    raw[rowStart] = 2; // filter type: Up
    for (let x = 0; x < width; x += 1) {
      const above = y > 0 ? indices[(y - 1) * width + x] : 0;
      raw[rowStart + 1 + x] = (indices[y * width + x] - above) & 0xff;
    }
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('PLTE', plte),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ── SDF helpers (coords normalised to -1..1) ─────────────────────────────────
function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function cover(dist, feather = 0.014) {
  return 1 - smoothstep(-feather, feather, dist);
}

function sdRoundBox(x, y, hx, hy, r) {
  const dx = Math.abs(x) - (hx - r);
  const dy = Math.abs(y) - (hy - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function sdSegment(x, y, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy || 1e-6;
  const t = clamp01(((x - ax) * dx + (y - ay) * dy) / l2);
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

function sdPolygon(x, y, pts) {
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const sd = sdSegment(x, y, xi, yi, xj, yj);
    if (sd < d) d = sd;
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside ? -d : d;
}

function sdRhombus(x, y, hx, hy) {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const d = (ax / hx + ay / hy - 1) * Math.min(hx, hy) * 0.7071;
  return d;
}

function rot(x, y, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}

// ── Redesigned Apple/macOS-quality geometric marks ───────────────────────────
// Each glyph returns coverage 0..1 (primary white ink + optional secondary
// subtle translucent layer via { primary, secondary }).
const glyphs = {
  // ART Workspace: Crisp floating orbital ring + bright satellite dot
  orbit(x, y) {
    const r = Math.hypot(x, y + 0.02);
    const ring = cover(Math.abs(r - 0.36) - 0.095);
    const core = cover(Math.hypot(x, y + 0.02) - 0.145);
    const sat = cover(Math.hypot(x - 0.42, y + 0.42) - 0.125);
    return { primary: Math.max(ring, sat), secondary: core * 0.45 };
  },

  // Nova Team: Bold layered double-chevron crest (clean teamwork mark)
  peaks(x, y) {
    const top = Math.min(
      sdSegment(x, y, -0.44, 0.06, 0, -0.34),
      sdSegment(x, y, 0, -0.34, 0.44, 0.06),
    );
    const bot = Math.min(
      sdSegment(x, y, -0.38, 0.36, 0, 0.02),
      sdSegment(x, y, 0, 0.02, 0.38, 0.36),
    );
    return { primary: cover(top - 0.095), secondary: cover(bot - 0.085) * 0.65 };
  },

  // ART Studio: Sleek 4-point Gemini/Apple spark + companion tiny spark
  spark(x, y) {
    const mainD = Math.pow(Math.abs(x + 0.04), 0.56) + Math.pow(Math.abs(y + 0.02), 0.56) - 0.72;
    const sx = (x - 0.42) * 2.1;
    const sy = (y + 0.42) * 2.1;
    const miniD = Math.pow(Math.abs(sx), 0.56) + Math.pow(Math.abs(sy), 0.56) - 0.58;
    return { primary: cover(mainD, 0.025), secondary: cover(miniD, 0.04) * 0.85 };
  },

  // Siam Workspace: Two sleek interlocking wave ribbons
  wave(x, y) {
    const y1 = 0.17 * Math.sin(x * 3.1 - 0.2) - 0.14;
    const y2 = 0.17 * Math.sin(x * 3.1 - 0.2) + 0.18;
    const mask = cover(Math.abs(x) - 0.5, 0.02);
    const upper = cover(Math.abs(y - y1) - 0.085) * mask;
    const lower = cover(Math.abs(y - y2) - 0.085) * mask;
    return { primary: upper, secondary: lower * 0.62 };
  },

  // Green Office: Balanced 4-leaf geometric clover (clean symmetry)
  bloom(x, y) {
    const [rx, ry] = rot(x, y, Math.PI / 4);
    const d1 = sdRoundBox(rx - 0.19, ry - 0.19, 0.22, 0.22, 0.21);
    const d2 = sdRoundBox(rx + 0.19, ry - 0.19, 0.22, 0.22, 0.21);
    const d3 = sdRoundBox(rx - 0.19, ry + 0.19, 0.22, 0.22, 0.21);
    const d4 = sdRoundBox(rx + 0.19, ry + 0.19, 0.22, 0.22, 0.21);
    const center = cover(Math.hypot(x, y) - 0.11);
    return {
      primary: Math.max(cover(d1), cover(d4)),
      secondary: Math.max(cover(d2) * 0.68, cover(d3) * 0.68, center * 0.9),
    };
  },

  // Sunrise Labs: Crisp Apple Bento 2×2 tiles (3 solid + 1 luminous pill)
  tiles(x, y) {
    const tl = cover(sdRoundBox(x + 0.26, y + 0.26, 0.21, 0.21, 0.095));
    const bl = cover(sdRoundBox(x + 0.26, y - 0.26, 0.21, 0.21, 0.095));
    const br = cover(sdRoundBox(x - 0.26, y - 0.26, 0.21, 0.21, 0.095));
    const tr = cover(sdRoundBox(x - 0.26, y + 0.26, 0.21, 0.21, 0.21));
    return { primary: Math.max(tl, bl, br), secondary: tr * 0.6 };
  },

  // Rose Desk: Plump, clean geometric heart
  heart(x, y) {
    const [rx, ry] = rot(x, y - 0.08, Math.PI / 4);
    const d = Math.min(
      sdRoundBox(rx, ry, 0.29, 0.29, 0.06),
      Math.hypot(rx, ry + 0.27) - 0.29,
      Math.hypot(rx + 0.27, ry) - 0.29,
    );
    return { primary: cover(d), secondary: 0 };
  },

  // Graphite: Minimal luxury compass diamond needle + hairline ring
  compass(x, y) {
    const r = Math.hypot(x, y);
    const ring = cover(Math.abs(r - 0.5) - 0.048);
    const [u, v] = rot(x, y, -Math.PI / 4);
    const north = sdPolygon(u, v, [
      [0, -0.34],
      [0.125, 0],
      [-0.125, 0],
    ]);
    const south = sdPolygon(u, v, [
      [0, 0.34],
      [0.125, 0],
      [-0.125, 0],
    ]);
    return {
      primary: Math.max(cover(north), ring * 0.72),
      secondary: cover(south) * 0.45,
    };
  },

  // Midnight Ops: Crisp isometric stacked diamond layers
  layers(x, y) {
    const top = cover(sdRhombus(x, y + 0.22, 0.48, 0.24));
    const mid = Math.min(
      sdSegment(x, y, -0.44, 0.02, 0, 0.24),
      sdSegment(x, y, 0, 0.24, 0.44, 0.02),
    );
    const bot = Math.min(
      sdSegment(x, y, -0.44, 0.26, 0, 0.48),
      sdSegment(x, y, 0, 0.48, 0.44, 0.26),
    );
    return {
      primary: top,
      secondary: Math.max(cover(mid - 0.065) * 0.72, cover(bot - 0.065) * 0.45),
    };
  },

  // Lens Studio: Sleek rounded camera aperture
  aperture(x, y) {
    const r = Math.hypot(x, y);
    const outer = cover(Math.abs(r - 0.46) - 0.052);
    let blades = 0;
    for (let i = 0; i < 6; i += 1) {
      const a = (i * Math.PI) / 3;
      const ax = Math.cos(a) * 0.19;
      const ay = Math.sin(a) * 0.19;
      const bx = Math.cos(a + 0.62) * 0.42;
      const by = Math.sin(a + 0.62) * 0.42;
      blades = Math.max(blades, cover(sdSegment(x, y, ax, ay, bx, by) - 0.04));
    }
    return { primary: Math.max(outer, cover(r - 0.145)), secondary: blades * 0.78 };
  },

  // Vita Clinic: Crisp rounded ECG trace with soft backing circle
  pulse(x, y) {
    const pts = [
      [-0.52, 0.02],
      [-0.24, 0.02],
      [-0.1, 0.3],
      [0.08, -0.34],
      [0.24, 0.02],
      [0.52, 0.02],
    ];
    let d = Infinity;
    for (let i = 1; i < pts.length; i += 1) {
      d = Math.min(d, sdSegment(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
    }
    const halo = cover(Math.hypot(x, y) - 0.56);
    return { primary: cover(d - 0.068), secondary: halo * 0.14 };
  },

  // Indigo Lab: Sharp modern lightning crest
  bolt(x, y) {
    const pts = [
      [0.12, -0.56],
      [-0.38, 0.06],
      [-0.02, 0.06],
      [-0.14, 0.56],
      [0.38, -0.08],
      [0.02, -0.08],
    ];
    return { primary: cover(sdPolygon(x, y, pts), 0.012), secondary: 0 };
  },
};

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function renderMark(glyph, colorFrom, colorTo) {
  const [fr, fg, fb] = hexToRgb(colorFrom);
  const [tr, tg, tb] = hexToRgb(colorTo);

  // Build a crisp 256-colour indexed palette:
  //   0..31   = smooth 32-step diagonal background gradient
  //   32..47  = shadow ramp (darker midpoint)
  //   48..255 = 13 gradient bands × 16 white-blend alpha levels (razor-sharp AA + translucency!)
  const GRAD_STEPS = 32;
  const SHD_STEPS = 16;
  const FG_BANDS = 13;
  const FG_ALPHA = 16;
  const palette = [];

  for (let i = 0; i < GRAD_STEPS; i += 1) {
    const t = i / (GRAD_STEPS - 1);
    palette.push([
      Math.round(fr + (tr - fr) * t),
      Math.round(fg + (tg - fg) * t),
      Math.round(fb + (tb - fb) * t),
    ]);
  }
  for (let i = 0; i < SHD_STEPS; i += 1) {
    const t = i / (SHD_STEPS - 1);
    const shade = 0.82;
    palette.push([
      Math.round((fr + (tr - fr) * t) * shade),
      Math.round((fg + (tg - fg) * t) * shade),
      Math.round((fb + (tb - fb) * t) * shade),
    ]);
  }
  for (let b = 0; b < FG_BANDS; b += 1) {
    const gt = b / (FG_BANDS - 1);
    const br = fr + (tr - fr) * gt;
    const bg = fg + (tg - fg) * gt;
    const bb = fb + (tb - fb) * gt;
    for (let a = 0; a < FG_ALPHA; a += 1) {
      const alpha = a / (FG_ALPHA - 1);
      palette.push([
        Math.round(br + (255 - br) * alpha),
        Math.round(bg + (255 - bg) * alpha),
        Math.round(bb + (255 - bb) * alpha),
      ]);
    }
  }

  const indices = Buffer.alloc(SIZE * SIZE);

  for (let py = 0; py < SIZE; py += 1) {
    for (let px = 0; px < SIZE; px += 1) {
      let pri = 0;
      let sec = 0;
      let shd = 0;

      for (let sy = 0; sy < SAMPLES; sy += 1) {
        for (let sx = 0; sx < SAMPLES; sx += 1) {
          const x = ((px + (sx + 0.5) / SAMPLES) / SIZE) * 2 - 1;
          const y = ((py + (sy + 0.5) / SAMPLES) / SIZE) * 2 - 1;
          const res = glyph(x, y);
          pri += res.primary;
          sec += res.secondary;

          const sh = glyph(x, y - 0.045);
          shd += Math.max(sh.primary, sh.secondary * 0.6);
        }
      }

      const inv = 1 / (SAMPLES * SAMPLES);
      pri = clamp01(pri * inv);
      sec = clamp01(sec * inv);
      shd = clamp01(shd * inv);

      const nx = px / (SIZE - 1);
      const ny = py / (SIZE - 1);
      const grad = clamp01(nx * 0.42 + ny * 0.72);
      const alpha = Math.max(pri, sec);

      let index;
      if (alpha > 0.02) {
        const band = Math.min(FG_BANDS - 1, Math.round(grad * (FG_BANDS - 1)));
        const aIdx = Math.min(FG_ALPHA - 1, Math.round(alpha * (FG_ALPHA - 1)));
        index = GRAD_STEPS + SHD_STEPS + band * FG_ALPHA + aIdx;
      } else if (shd > 0.25) {
        index = GRAD_STEPS + Math.min(SHD_STEPS - 1, Math.round(grad * (SHD_STEPS - 1)));
      } else {
        index = Math.min(GRAD_STEPS - 1, Math.round(grad * (GRAD_STEPS - 1)));
      }

      indices[py * SIZE + px] = index;
    }
  }

  return `data:image/png;base64,${encodeIndexedPng(SIZE, SIZE, indices, palette).toString('base64')}`;
}

const PRESETS = [
  {
    id: 'aurora',
    name: 'ART Workspace',
    tagline: 'จัดการวันทำงานของคุณให้ง่ายขึ้น',
    taglineEn: 'Manage your workday with ease',
    color: '#0066cc',
    from: '#2693ff',
    to: '#0047b3',
    glyph: 'orbit',
  },
  {
    id: 'nova',
    name: 'Nova Team',
    tagline: 'ทำงานเป็นทีมได้ลื่นไหล',
    taglineEn: 'Teamwork that flows',
    color: '#4f46e5',
    from: '#818cf8',
    to: '#3730a3',
    glyph: 'peaks',
  },
  {
    id: 'studio',
    name: 'ART Studio',
    tagline: 'พื้นที่สร้างสรรค์ของทีม',
    taglineEn: 'A creative space for your team',
    color: '#7c3aed',
    from: '#c084fc',
    to: '#6d28d9',
    glyph: 'spark',
  },
  {
    id: 'siam',
    name: 'Siam Workspace',
    tagline: 'ศูนย์รวมทุกงานไว้ในที่เดียว',
    taglineEn: 'Everything in one place',
    color: '#0f766e',
    from: '#2dd4bf',
    to: '#115e59',
    glyph: 'wave',
  },
  {
    id: 'garden',
    name: 'Green Office',
    tagline: 'ทำงานอย่างเป็นระเบียบทุกวัน',
    taglineEn: 'A tidy workday, every day',
    color: '#15803d',
    from: '#4ade80',
    to: '#166534',
    glyph: 'bloom',
  },
  {
    id: 'sunrise',
    name: 'Sunrise Labs',
    tagline: 'เริ่มวันใหม่อย่างมีพลัง',
    taglineEn: 'Start the day with energy',
    color: '#c2410c',
    from: '#fb923c',
    to: '#c2410c',
    glyph: 'tiles',
  },
  {
    id: 'rose',
    name: 'Rose Desk',
    tagline: 'โต๊ะทำงานที่เป็นของคุณ',
    taglineEn: 'A desk that feels like yours',
    color: '#db2777',
    from: '#f472b6',
    to: '#be185d',
    glyph: 'heart',
  },
  {
    id: 'graphite',
    name: 'Graphite',
    tagline: 'เรียบง่ายแต่ทรงพลัง',
    taglineEn: 'Simple, yet powerful',
    color: '#1d1d1f',
    from: '#43434a',
    to: '#111114',
    glyph: 'compass',
  },
  {
    id: 'midnight',
    name: 'Midnight Ops',
    tagline: 'ทำงานข้ามคืนอย่างมีระบบ',
    taglineEn: 'Operations that never sleep',
    color: '#1e3a8a',
    from: '#3b82f6',
    to: '#0f172a',
    glyph: 'layers',
  },
  {
    id: 'lens',
    name: 'Lens Studio',
    tagline: 'มองภาพรวมของทุกงานชัดขึ้น',
    taglineEn: 'See the whole picture',
    color: '#334155',
    from: '#64748b',
    to: '#1e293b',
    glyph: 'aperture',
  },
  {
    id: 'vita',
    name: 'Vita Clinic',
    tagline: 'ดูแลตารางงานและสุขภาพไปพร้อมกัน',
    taglineEn: 'Work and wellbeing in step',
    color: '#be123c',
    from: '#fb7185',
    to: '#9f1239',
    glyph: 'pulse',
  },
  {
    id: 'indigo',
    name: 'Indigo Lab',
    tagline: 'ทดลองไอเดียใหม่ได้ทุกวัน',
    taglineEn: 'Room for a new idea every day',
    color: '#4338ca',
    from: '#6366f1',
    to: '#312e81',
    glyph: 'bolt',
  },
];

const entries = PRESETS.map((preset) => {
  const logo = renderMark(glyphs[preset.glyph], preset.from, preset.to);
  return `  {
    id: '${preset.id}',
    name: '${preset.name}',
    tagline: '${preset.tagline}',
    taglineEn: '${preset.taglineEn}',
    color: '${preset.color}',
    logo: '${logo}',
  },`;
});

const source = `// GENERATED FILE — run \`node scripts/generate-branding-presets.mjs\` to refresh.
//
// Ready-made name / tagline / logo combinations offered by the branding card.
// Each logo is a 512px PNG data URL, the only image shape the branding endpoints
// accept besides an http(s) link (SVG is refused on purpose: it can carry script).
// 512px is the largest size the PWA icon route serves, so a selected preset is
// never upscaled into a launcher slot.

export interface BrandPreset {
  id: string;
  name: string;
  tagline: string;
  /** English tagline shown when the interface language is English. */
  taglineEn?: string;
  /** Mark background colour, also used for the swatch in the picker. */
  color: string;
  /** PNG data URL, safe to send to the branding / workspace-branding endpoints. */
  logo: string;
}

export const BRAND_PRESETS: BrandPreset[] = [
${entries.join('\n')}
];
`;

const target = resolve(dirname(fileURLToPath(import.meta.url)), '../src/lib/brandingPresets.ts');
writeFileSync(target, source, 'utf8');
console.log(`wrote ${target} (${(source.length / 1024).toFixed(1)} KB)`);
