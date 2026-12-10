import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getOrCreateSyncToken, hoursAgo, siteUrl } from "@/lib/sync";
import { BrainLoading } from "@/components/app/BrainLoading";
import { AppClient } from "@/components/app/AppClient";
import type { SyncJob } from "@/lib/types";

async function Inner() {
  await io();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) redirect("/login");

  const since = hoursAgo(6);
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
