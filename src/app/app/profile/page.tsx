import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getOrCreateSyncToken, hoursAgo, siteUrl } from "@/lib/sync";
import { BrainLoading } from "@/components/app/BrainLoading";
import { Sources, type SourceStat } from "@/components/app/Sources";
import { ApiKeys } from "@/components/app/ApiKeys";
import type { SyncJob } from "@/lib/types";

async function Inner({ searchParams }: { searchParams: Promise<{ notion?: string }> }) {
  await io();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) redirect("/login");

  const since = hoursAgo(1);
  const [token, stats, jobs, notion, params] = await Promise.all([
    getOrCreateSyncToken(supabase, user.id),
    supabase.rpc("source_stats"),
    supabase.from("sync_jobs").select("*").gte("created_at", since).order("created_at"),
    supabase.rpc("notion_status").maybeSingle<{ workspace_name: string | null }>(),
    searchParams,
  ]);

  const github = user.identities?.find((i) => i.provider === "github");
  return (
    <>
      <Sources
        userId={user.id}
        command={`curl -fsSL ${siteUrl()}/s/${token} | sh`}
        stats={(stats.data ?? []) as SourceStat[]}
        initialJobs={(jobs.data ?? []) as SyncJob[]}
        since={since}
        githubLogin={(github?.identity_data?.user_name as string | undefined) ?? null}
        isAnonymous={!!user.is_anonymous}
        notionWorkspace={notion.data ? (notion.data.workspace_name ?? "your workspace") : null}
        notionNotice={params.notion ?? null}
      />
      <ApiKeys mcpUrl={`${siteUrl()}/api/mcp`} isAnonymous={!!user.is_anonymous} />
    </>
  );
}

export default function ProfilePage({ searchParams }: PageProps<"/app/profile">) {
  return (
    <Suspense fallback={<BrainLoading label="Counting what you've told me…" />}>
      <Inner searchParams={searchParams as Promise<{ notion?: string }>} />
    </Suspense>
  );
}
