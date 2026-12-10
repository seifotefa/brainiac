// Static product preview: one question, one sourced answer.
const sources = ["Claude Code · checkout-api · Nov 18", "Commit 4f2c9e1", "Codex run · Nov 19"];

export function Demo() {
  return (
    <div className="relative">
      <div className="glow-gold absolute -bottom-20 left-1/2 h-56 w-[85%] -translate-x-1/2 rounded-full" aria-hidden />
      <div className="card relative overflow-hidden text-left">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <span className="size-2.5 rounded-full bg-white/10" />
          <span className="size-2.5 rounded-full bg-white/10" />
          <span className="size-2.5 rounded-full bg-white/10" />
          <span className="ml-3 font-mono text-xs text-fg-3">brainiac</span>
        </div>
        <div className="space-y-8 p-5 sm:p-8">
          <div className="ml-auto w-fit max-w-[85%] rounded-[10px] border border-line bg-surface-2 px-4 py-2.5 text-[15px] text-fg">
            Why did we drop Stripe webhooks retries, and did I promise to fix anything?
          </div>
          <div className="max-w-[62ch] space-y-4 text-[15px] leading-relaxed text-fg-2">
            <p>
              <span className="text-fg">You removed the retry queue on Nov 18</span> after duplicate charges showed up
              in staging. The reasoning is in a Claude Code session in checkout-api, and the change landed in{" "}
              <span className="font-mono text-[13px] text-fg">4f2c9e1</span>.
            </p>
            <p>
              The next day you told Codex you&apos;d add idempotency keys before re-enabling retries.{" "}
              <span className="text-fg">That&apos;s still open.</span>
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              {sources.map((s) => (
                <span key={s} className="rounded-md border border-line px-2.5 py-1 font-mono text-xs text-fg-3">
                  {s}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
