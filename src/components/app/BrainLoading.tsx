import { Logo } from "@/components/Logo";

export function BrainLoading({ label = "Thinking about you…" }: { label?: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 py-32">
      <Logo size={40} glow />
      <p className="label-mono">{label}</p>
    </div>
  );
}
