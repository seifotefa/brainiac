import { ImageResponse } from "next/og";
import { logoSvg } from "@/lib/logo-paths";

export const alt = "Brainiac: One brain. All your intelligence.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OG() {
  const logo = `data:image/svg+xml;base64,${Buffer.from(logoSvg({ size: 220, padding: 0.1 })).toString("base64")}`;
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
          background: "radial-gradient(circle at 50% 35%, rgba(232,196,104,0.12), #0A0A0A 55%)",
          color: "#F5F5F5",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} width={200} height={200} alt="" />
        <div style={{ fontSize: 76, letterSpacing: "-0.03em", marginTop: 36, fontWeight: 500 }}>One brain.</div>
        <div style={{ fontSize: 76, letterSpacing: "-0.03em", color: "#A1A1A1", fontWeight: 500 }}>
          All your intelligence.
        </div>
      </div>
    ),
    size,
  );
}
