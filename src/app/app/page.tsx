import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { BrainLoading } from "@/components/app/BrainLoading";

async function Inner() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return (
    <main className="mx-auto flex max-w-xl flex-1 flex-col items-center justify-center px-5 text-center">
      <p className="label-mono">Signed in</p>
      <h1 className="mt-4 text-3xl font-medium tracking-[-0.03em]">
        Hello, {data.user?.user_metadata?.user_name ?? "anonymous human"}.
      </h1>
    </main>
  );
}

export default function AppHome() {
  return (
    <Suspense fallback={<BrainLoading />}>
      <Inner />
    </Suspense>
  );
}
