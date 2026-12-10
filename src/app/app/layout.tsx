import Link from "next/link";
import { Wordmark } from "@/components/Logo";
import { SignOut } from "@/components/app/SignOut";

export default function AppLayout({ children }: LayoutProps<"/app">) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-bg/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Link href="/app" aria-label="Brainiac">
            <Wordmark size={20} />
          </Link>
          <nav className="flex items-center gap-5">
            <Link href="/app/profile" className="text-sm text-fg-2 transition-colors hover:text-fg">
              Sources
            </Link>
            <SignOut />
          </nav>
        </div>
      </header>
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}
