// Regenerate the checked-in, browser-sized previews using the locked Next.js sharp package.
import sharp from "sharp";
import { fileURLToPath } from "node:url";
import { readdir } from "node:fs/promises";
import path from "node:path";

const root = fileURLToPath(new URL("../public/", import.meta.url));
const covers = path.join(root, "vendor/research-cover");
sharp.concurrency(2);
for (const name of await readdir(covers)) {
  if (!/^[a-z-]+\.webp$/.test(name) || name === "brand.webp") continue;
  for (const width of [768, 1536]) {
    const out = name.replace(".webp", "-" + width + ".webp");
    await sharp(path.join(covers, name))
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: width === 768 ? 76 : 82, effort: 5 })
      .toFile(path.join(covers, out));
  }
}
await sharp(path.join(root, "logo.png"))
  .resize({ width: 144, withoutEnlargement: true })
  .webp({ quality: 90, alphaQuality: 100 })
  .toFile(path.join(covers, "brand.webp"));
