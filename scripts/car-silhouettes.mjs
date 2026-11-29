// Makes the black-and-white car silhouettes used as a project car's cover until
// the owner adds a photo: public/cars/silhouette-1955.webp, -1956, -1957.
// Drawn from the parts finder's year pictures (public/planner/year-195x.png):
// every non-see-through pixel becomes Onyx Black. Runs before dev and build;
// skips any silhouette that's newer than its picture.
import fs from 'node:fs';
import path from 'node:path';

let sharp;
try {
  sharp = (await import('sharp')).default;
} catch {
  console.warn('Car silhouettes: sharp is not installed, so they weren’t made.');
  process.exit(0);
}

const out = path.resolve('public/cars');
fs.mkdirSync(out, { recursive: true });
for (const y of [1955, 1956, 1957]) {
  const src = path.resolve(`public/planner/year-${y}.png`);
  const dest = path.join(out, `silhouette-${y}.webp`);
  if (!fs.existsSync(src)) continue;
  if (fs.existsSync(dest) && fs.statSync(dest).mtimeMs >= fs.statSync(src).mtimeMs) continue;
  // Read the picture's pixels, then paint every solid one Onyx Black and clear the rest.
  const { data, info } = await sharp(src).ensureAlpha().trim({ threshold: 20 }).raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const solid = data[i + 3] >= 110;
    data[i] = 0x1d;
    data[i + 1] = 0x1f;
    data[i + 2] = 0x22;
    data[i + 3] = solid ? 255 : 0;
  }
  await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .resize({ width: 1200, withoutEnlargement: true })
    .webp({ quality: 90, alphaQuality: 100 })
    .toFile(dest);
  console.log(`Car silhouettes: made ${path.basename(dest)}`);
}
