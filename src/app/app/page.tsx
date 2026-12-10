import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getOrCreateSyncToken, siteUrl } from "@/lib/sync";
import { BrainLoading } from "@/components/app/BrainLoading";
import { AppClient } from "@/components/app/AppClient";
import type { SyncJob } from "@/lib/types";

async function Inner() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) redirect("/login");

  const since = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
  const [token, chunkCount, jobs] = await Promise.all([
    getOrCreateSyncToken(supabase, user.id),
    supabase.from("chunks").select("id", { count: "exact", head: true }),
    supabase.from("sync_jobs").select("*").gte("created_at", since).order("created_at"),
  ]);

  const command = `curl -fsSL ${siteUrl()}/s/${token} | sh`;
  return (
    <AppClient
      userId={user.id}
      command={command}
      initialJobs={(jobs.data ?? []) as SyncJob[]}
      hasData={(chunkCount.count ?? 0) > 0}
      since={since}
    />
  );
}

export default function AppHome() {
  return (
    <Suspense fallback={<BrainLoading />}>
      <Inner />
    </Suspense>
  );
}
