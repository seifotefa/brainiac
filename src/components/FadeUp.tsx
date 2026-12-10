"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";

export function FadeUp({
  children,
  delay = 0,
  className,
  y = 12,
  immediate = false,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  y?: number;
  immediate?: boolean;
}) {
  const reduce = useReducedMotion();
  const initial = reduce ? { opacity: 0 } : { opacity: 0, y };
  const to = { opacity: 1, y: 0 };
  return (
    <motion.div
      className={className}
      initial={initial}
      {...(immediate ? { animate: to } : { whileInView: to, viewport: { once: true, margin: "-60px" } })}
      transition={{ duration: 0.4, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
