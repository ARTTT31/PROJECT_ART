#!/usr/bin/env node
/**
 * Generates iOS launch (splash) images into `public/splash/`.
 *
 * iOS ignores the manifest's background_color and paints a plain white splash
 * unless `apple-touch-startup-image` links match the device. `app/layout.tsx`
 * builds those links from `src/lib/pwa/splash-devices.json`; this script draws
 * the PNGs for every device in that list, in light and dark themes, from the
 * bundled workspace mark.
 *
 *     node scripts/generate-splash.mjs
 */
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const OUT = join(ROOT, 'public', 'splash');
const MARK = join(ROOT, 'public', 'workspace-mark.svg');
const DEVICES = JSON.parse(
  await readFile(join(ROOT, 'src', 'lib', 'pwa', 'splash-devices.json'), 'utf8'),
);

const THEMES = [
  { name: 'light', background: '#f5f5f7' },
  { name: 'dark', background: '#121214' },
];

await mkdir(OUT, { recursive: true });
const markSvg = await readFile(MARK);

let written = 0;
for (const { width, height, dpr } of DEVICES) {
  const pixelWidth = width * dpr;
  const pixelHeight = height * dpr;
  const logoSize = Math.round(Math.min(pixelWidth, pixelHeight) * 0.24);
  const logo = await sharp(markSvg, { density: 384 })
    .resize(logoSize, logoSize, { fit: 'contain' })
    .png()
    .toBuffer();

  for (const theme of THEMES) {
    await sharp({
      create: {
        width: pixelWidth,
        height: pixelHeight,
        channels: 3,
        background: theme.background,
      },
    })
      .composite([{ input: logo, gravity: 'centre' }])
      .png({ compressionLevel: 9 })
      .toFile(join(OUT, `${theme.name}-${pixelWidth}x${pixelHeight}.png`));
    written += 1;
  }
}

console.log(`[splash] wrote ${written} images for ${DEVICES.length} devices into public/splash`);
