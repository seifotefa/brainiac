"use client";

// Placeholder window; the full animated demo lands in a later step.
export function Demo() {
  return (
    <div className="relative">
      <div className="glow-gold absolute -bottom-24 left-1/2 h-48 w-[80%] -translate-x-1/2 rounded-full" aria-hidden />
      <div className="card relative overflow-hidden">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <span className="size-3 rounded-full bg-[#ff5f57]/80" />
          <span className="size-3 rounded-full bg-[#febc2e]/80" />
          <span className="size-3 rounded-full bg-[#28c840]/80" />
        </div>
        <div className="h-[420px] p-6 font-mono text-sm text-fg-2">
          <span className="text-gold">$</span> brainiac --warming-up
        </div>
      </div>
    </div>
  );
}
