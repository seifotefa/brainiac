"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { SyncJob } from "@/lib/types";

/** Live view of the user's sync_jobs via Supabase Realtime (with a quiet polling safety net). */
export function useSyncJobs(userId: string, initial: SyncJob[], since?: string) {
  const [jobs, setJobs] = useState<SyncJob[]>(initial);
  const supabase = useRef(createClient()).current;

  useEffect(() => {
    const upsert = (row: SyncJob) =>
      setJobs((prev) => {
        if (since && row.created_at < since) return prev;
        const rest = prev.filter((j) => j.id !== row.id);
        return [...rest, row].sort((a, b) => a.created_at.localeCompare(b.created_at));
      });

    const channel = supabase
      .channel(`sync_jobs:${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sync_jobs", filter: `user_id=eq.${userId}` },
        (payload) => {
          if (payload.new && "id" in payload.new) upsert(payload.new as SyncJob);
        },
      )
      .subscribe();

    const poll = setInterval(async () => {
      let q = supabase.from("sync_jobs").select("*").eq("user_id", userId).order("created_at");
      if (since) q = q.gte("created_at", since);
      const { data } = await q;
      if (data) setJobs(data as SyncJob[]);
    }, 5000);

    return () => {
      clearInterval(poll);
      supabase.removeChannel(channel);
    };
  }, [supabase, userId, since]);

  return jobs;
}
