import Link from "next/link";
import { Logo } from "@/components/Logo";

export default function Login() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-5 text-center">
      <Logo size={56} glow />
      <h1 className="mt-8 text-3xl font-medium tracking-[-0.03em]">Sign-in is warming up.</h1>
      <p className="mt-3 text-fg-2">Your replacement is almost ready.</p>
      <Link href="/" className="btn btn-secondary mt-8">
        ← Back
      </Link>
    </main>
  );
}
