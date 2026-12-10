import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const alt = "Brainiac: One brain. All your intelligence.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OG() {
  const logo = `data:image/png;base64,${(await readFile(join(process.cwd(), "public/logo.png"))).toString("base64")}`;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "#0A0A0A",
          color: "#F5F5F5",
        }}
      >
        <img src={logo} width={260} height={260} alt="" />
        <div style={{ display: "flex", fontSize: 68, letterSpacing: "-0.03em", marginTop: 40, fontWeight: 500 }}>
          One brain.&nbsp;<span style={{ color: "#A1A1A1" }}>All your intelligence.</span>
        </div>
      </div>
    ),
    size,
  );
}
