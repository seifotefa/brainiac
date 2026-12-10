import { SOURCE_LABEL, type Citation } from "@/lib/types";

export function formatChipDate(d: string | null) {
  if (!d) return "undated";
  const date = new Date(d);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

export function CitationChip({
  source,
  date,
  project,
  n,
  label,
}: {
  source?: Citation["source"];
  date?: string | null;
  project?: string | null;
  n?: number;
  label?: string;
}) {
  const text = label ?? [source ? SOURCE_LABEL[source] : null, formatChipDate(date ?? null), project].filter(Boolean).join(" · ");
  return (
    <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-line bg-surface px-2.5 py-1 font-mono text-[11px] leading-none text-fg-2 transition-colors hover:border-line-strong hover:text-fg">
      <span className="size-1.5 shrink-0 rounded-full bg-gold shadow-[0_0_6px_rgba(232,196,104,0.6)]" />
      {n !== undefined && <span className="text-fg-3">{n}</span>}
      <span className="truncate">{text}</span>
    </span>
  );
}
