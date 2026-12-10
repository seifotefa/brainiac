import Image from "next/image";
import { BRAIN_PATHS, SPARK_PATH } from "@/lib/logo-paths";

/** The real brand mark (public/logo.png). */
export function LogoMark({ size = 28, preload = false, className = "" }: { size?: number; preload?: boolean; className?: string }) {
  return (
    <Image
      src="/logo.png"
      alt="Brainiac"
      width={size}
      height={size}
      preload={preload}
      className={`shrink-0 select-none ${className}`}
      draggable={false}
    />
  );
}

export function Logo({ size = 28, glow = false, className = "" }: { size?: number; glow?: boolean; className?: string }) {
  return (
    <span className={`relative inline-flex shrink-0 ${className}`} style={{ width: size, height: size }}>
      {glow && (
        <span
          aria-hidden
          className="glow-gold pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{ width: size * 5, height: size * 5 }}
        />
      )}
      <svg viewBox="8 0 112 112" width={size} height={size} className="relative" aria-label="Brainiac">
        {BRAIN_PATHS.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="#F5F5F5"
            strokeWidth={size > 48 ? 2.6 : 4.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        <path d={SPARK_PATH} fill="#E8C468" className="spark" />
      </svg>
    </span>
  );
}

export function Wordmark({ size = 22 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <Logo size={size} />
      <span className="text-[15px] font-medium tracking-[-0.02em] text-fg">Brainiac</span>
    </span>
  );
}
