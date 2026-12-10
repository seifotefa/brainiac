// Generates public/logo.png and app icons from the shared SVG mark.
// Only runs if public/logo.png is missing (a hand-made logo always wins).
import sharp from "sharp";
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { execSync } from "node:child_process";

const ts = execSync(
  `node --experimental-strip-types -e "import('./src/lib/logo-paths.ts').then(m=>process.stdout.write(m.logoSvg({size:512})))"`,
).toString();

mkdirSync("public", { recursive: true });
if (!existsSync("public/logo.png") || process.argv.includes("--force")) {
  await sharp(Buffer.from(ts)).png().toFile("public/logo.png");
  console.log("wrote public/logo.png");
}
writeFileSync("public/logo.svg", ts);
await sharp("public/logo.png").resize(512, 512).png().toFile("src/app/icon.png");
await sharp("public/logo.png").resize(180, 180).png().toFile("src/app/apple-icon.png");
console.log("wrote icons");
