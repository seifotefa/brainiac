"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CopyCommand } from "./CopyCommand";

type Key = { id: string; name: string; prefix: string; created_at: string; last_used_at: string | null };

const when = (d: string | null) =>
  d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "never";

/** Agent access: mint/revoke API keys and show how to plug the MCP server into an agent. */
export function ApiKeys({ mcpUrl, isAnonymous }: { mcpUrl: string; isAnonymous: boolean }) {
  const [supabase] = useState(createClient);
  const [keys, setKeys] = useState<Key[] | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchKeys = useCallback(async () => {
    const { data, error } = await supabase
      .from("api_keys")
      .select("id, name, prefix, created_at, last_used_at")
      .is("revoked_at", null)
      .order("created_at", { ascending: false });
    return { keys: (data ?? []) as Key[], error: error?.message ?? null };
  }, [supabase]);

  const load = useCallback(async () => {
    const res = await fetchKeys();
    setKeys(res.keys);
    if (res.error) setError(res.error);
  }, [fetchKeys]);

  useEffect(() => {
    let live = true;
    fetchKeys().then((res) => {
      if (!live) return;
      setKeys(res.keys);
      if (res.error) setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [fetchKeys]);

  async function create() {
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.rpc("create_api_key", { p_name: "Agent" });
    setBusy(false);
    if (error) return setError(error.message);
    setFresh(data as string);
    load();
  }

  async function revoke(id: string) {
    const { error } = await supabase.from("api_keys").update({ revoked_at: new Date().toISOString() }).eq("id", id);
    if (error) return setError(error.message);
    load();
  }

  const command = `claude mcp add --transport http brainiac ${mcpUrl} --header "Authorization: Bearer ${fresh ?? "<your key>"}"`;

  return (
    <section className="mx-auto w-full max-w-6xl px-5 pb-20 sm:px-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.2 }}
        className="card p-6 sm:p-8"
      >
        <p className="label-mono">Agents</p>
        <h2 className="mt-3 text-2xl font-medium tracking-[-0.02em]">Plug your brain into an agent.</h2>
        <p className="mt-2 max-w-xl text-sm text-fg-2">
          Brainiac speaks MCP. Give Claude Code, Cursor or any MCP client a key and it can search everything you&apos;ve
          synced. Keys can read your memories, so treat them like passwords. Limit: one tool call every 30 seconds.
        </p>

        <AnimatePresence>
          {fresh && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="mt-6 space-y-3 overflow-hidden"
            >
              <p className="text-sm text-fg">New key. It won&apos;t be shown again:</p>
              <CopyCommand command={fresh} />
            </motion.div>
          )}
        </AnimatePresence>

        <div className="mt-6 space-y-3">
          <p className="text-sm text-fg-2">Add it to Claude Code:</p>
          <CopyCommand command={command} />
          <p className="text-xs text-fg-3">
            Other clients: Streamable HTTP at <code className="font-mono">{mcpUrl}</code> with an{" "}
            <code className="font-mono">Authorization: Bearer</code> header. Tools: search_memories, recent_activity,
            ask_brain, list_sources.
          </p>
        </div>

        <div className="mt-8 flex items-center justify-between gap-4">
          <p className="text-sm font-medium">Your keys</p>
          {isAnonymous ? (
            <span className="text-xs text-fg-3">Sign in with GitHub to create keys.</span>
          ) : (
            <button onClick={create} disabled={busy} className="btn btn-secondary btn-sm">
              {busy ? "Minting…" : "New key"}
            </button>
          )}
        </div>
        {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
        <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
          {keys === null ? (
            <li className="px-4 py-3 text-sm text-fg-3">Loading…</li>
          ) : keys.length === 0 ? (
            <li className="px-4 py-3 text-sm text-fg-3">No keys yet.</li>
          ) : (
            keys.map((k) => (
              <li key={k.id} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="min-w-0">
                  <code className="font-mono text-[13px] text-fg">{k.prefix}…</code>
                  <p className="text-xs text-fg-3">
                    Created {when(k.created_at)} · last used {when(k.last_used_at)}
                  </p>
                </div>
                <button onClick={() => revoke(k.id)} className="btn btn-secondary btn-sm">
                  Revoke
                </button>
              </li>
            ))
          )}
        </ul>
      </motion.div>
    </section>
  );
}
