// Brainiac mark: white line-art brain with a gold spark.
// Shared by the React <Logo/>, the OG image, and the PNG generator script.

const leftHemisphere = [
  "M64 24 C54 15 38 16 32 28 C21 30 14 41 18 51 C10 58 11 72 19 78 C17 90 27 100 39 97 C45 107 58 108 64 100",
  "M32 28 C38 33 40 40 35 47",
  "M18 51 C27 50 33 56 31 64",
  "M19 78 C29 75 37 79 38 87",
  "M49 38 C55 43 55 53 48 58",
  "M44 70 C52 69 57 76 54 85",
];

const mirror = (d: string) =>
  d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x, y) => `${128 - Number(x)} ${y}`);

export const BRAIN_PATHS = [...leftHemisphere, ...leftHemisphere.map(mirror), "M64 24 L64 100"];

// Four-point spark, centred at (104, 18).
export const SPARK_PATH =
  "M104 6 C105 14 108 17 116 18 C108 19 105 22 104 30 C103 22 100 19 92 18 C100 17 103 14 104 6 Z";

export const GOLD = "#E8C468";

export function logoSvg({ size = 512, background = "#0A0A0A", padding = 0.18 } = {}) {
  const pad = 128 * padding;
  const vb = `${-pad} ${-pad + 4} ${128 + pad * 2} ${128 + pad * 2}`;
  const brain = BRAIN_PATHS.map(
    (d) => `<path d="${d}" fill="none" stroke="#F5F5F5" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  ).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${vb}">
<rect x="${-pad}" y="${-pad + 4}" width="${128 + pad * 2}" height="${128 + pad * 2}" fill="${background}"/>
<defs><radialGradient id="g" cx="104" cy="18" r="22" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${GOLD}" stop-opacity="0.45"/><stop offset="1" stop-color="${GOLD}" stop-opacity="0"/></radialGradient></defs>
<circle cx="104" cy="18" r="22" fill="url(#g)"/>
${brain}
<path d="${SPARK_PATH}" fill="${GOLD}"/>
</svg>`;
}
