import type { CSSProperties, ReactNode } from "react";

/**
 * Entrance fade driven by a CSS keyframe, so it plays from first paint with no JS and never waits on an
 * intersection observer: content is always visible, even if the page is never scrolled or hydrated.
 * `immediate` is kept for call-site compatibility; every instance now animates on load.
 */
export function FadeUp({
  children,
  delay = 0,
  className = "",
  y = 12,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  y?: number;
  immediate?: boolean;
}) {
  return (
    <div
      className={`fade-up ${className}`}
      style={{ "--fade-delay": `${delay}s`, "--fade-y": `${y}px` } as CSSProperties}
    >
      {children}
    </div>
  );
}
