import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getOrCreateSyncToken, hoursAgo, siteUrl } from "@/lib/sync";
import { BrainLoading } from "@/components/app/BrainLoading";
import { Sources, type SourceStat } from "@/components/app/Sources";
import type { SyncJob } from "@/lib/types";

async function Inner() {
  await io();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) redirect("/login");

  const since = hoursAgo(1);
  const [token, stats, jobs] = await Promise.all([
    getOrCreateSyncToken(supabase, user.id),
    supabase.rpc("source_stats"),
    supabase.from("sync_jobs").select("*").gte("created_at", since).order("created_at"),
  ]);

  const github = user.identities?.find((i) => i.provider === "github");
  return (
    <Sources
      userId={user.id}
      command={`curl -fsSL ${siteUrl()}/s/${token} | sh`}
      stats={(stats.data ?? []) as SourceStat[]}
      initialJobs={(jobs.data ?? []) as SyncJob[]}
      since={since}
      githubLogin={(github?.identity_data?.user_name as string | undefined) ?? null}
      isAnonymous={!!user.is_anonymous}
    />
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<BrainLoading label="Counting what you've told me…" />}>
      <Inner />
    </Suspense>
  );
}
