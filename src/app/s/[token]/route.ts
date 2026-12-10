// GET /s/<token> → a POSIX shell script that ships Claude Code + Codex history to the brain.

const script = (token: string, ingest: string, site: string) => `#!/bin/sh
# Brainiac sync script. Reads ~/.claude/projects and ~/.codex/sessions,
# uploads the newest 200 session logs (<2MB each) to your brain. Nothing else.
# Source: https://github.com/seifotefa/brainiac
set -u

TOKEN='${token}'
INGEST='${ingest}'
SITE='${site}'

G=$(printf '\\033[38;2;232;196;104m'); D=$(printf '\\033[2m'); B=$(printf '\\033[1m'); R=$(printf '\\033[0m')
TAB=$(printf '\\t')
say()  { printf '%s→%s %s\\n' "$G" "$R" "$1"; }
ok()   { printf '%s✓%s %s\\n' "$G" "$R" "$1"; }
die()  { printf '\\n%s✗%s %s\\n\\n' "$G" "$R" "$1"; exit 1; }
nap()  { sleep "\${1:-0.35}" 2>/dev/null || true; }

command -v curl >/dev/null 2>&1 || die "curl is required. Even Brainiac can't fix that."

printf '\\n  %s✦%s %sBrainiac%s %s· feeding your new brain%s\\n\\n' "$G" "$R" "$B" "$R" "$D" "$R"
nap

LIST=$(mktemp 2>/dev/null || echo "/tmp/brainiac.$$")
trap 'rm -f "$LIST" "$LIST.all"' EXIT INT TERM

collect() {
  [ -d "$1" ] || return 0
  find "$1" -type f -name '*.jsonl' -size -2048k 2>/dev/null | while IFS= read -r f; do
    m=$(stat -f %m "$f" 2>/dev/null || stat -c %Y "$f" 2>/dev/null || echo 0)
    printf '%s\\t%s\\t%s\\n' "$m" "$2" "$f"
  done
}

say "scanning your machine (politely)…"
{ collect "$HOME/.claude/projects" claude_code; collect "\${CODEX_HOME:-$HOME/.codex}/sessions" codex; } > "$LIST.all"
sort -rn "$LIST.all" | head -n 200 | cut -f2- | sort -s -t "$TAB" -k1,1 > "$LIST"

CLAUDE=$(grep -c "^claude_code$TAB" "$LIST" 2>/dev/null || true); CLAUDE=\${CLAUDE:-0}
CODEX=$(grep -c "^codex$TAB" "$LIST" 2>/dev/null || true); CODEX=\${CODEX:-0}
TOTAL=$((CLAUDE + CODEX))

say "found $CLAUDE Claude Code sessions"; nap
say "found $CODEX Codex sessions"; nap
[ "$TOTAL" -gt 0 ] || die "No sessions found. Have you tried actually using an AI? Then run this again."

say "judging your variable names…"; nap 0.6
JMIW=$(cut -f2 "$LIST" | tr '\\n' '\\0' | xargs -0 grep -ohi "just make it work" 2>/dev/null | wc -l | tr -d ' ')
if [ "\${JMIW:-0}" -gt 0 ]; then say "found $JMIW times you said 'just make it work'"; else say "you never said 'just make it work'. suspicious."; fi
nap

RESP=$(curl -sS -X POST "$INGEST" -H 'Content-Type: application/json' \\
  -d "{\\"action\\":\\"start\\",\\"token\\":\\"$TOKEN\\",\\"claude\\":$CLAUDE,\\"codex\\":$CODEX}") || die "Couldn't reach the brain. Check your internet, human."
JOB=$(printf '%s' "$RESP" | sed -n 's/.*"job":"\\([^"]*\\)".*/\\1/p')
[ -n "$JOB" ] || die "The brain said no: $RESP (token expired? grab a fresh command at $SITE/app)"

printf '\\n'
DONE=0
bar() {
  w=28; f=$((DONE * w / TOTAL)); e=$((w - f))
  fill=$(printf '%*s' "$f" '' | tr ' ' '#'); empty=$(printf '%*s' "$e" '' | tr ' ' '.')
  printf '\\r  %s%s%s%s%s  %s/%s sessions absorbed ' "$G" "$fill" "$D" "$empty" "$R" "$DONE" "$TOTAL"
}

upload() {
  src=$1; shift
  n=$(( $# / 2 ))
  code=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$INGEST" \\
    -F "token=$TOKEN" -F "job=$JOB" -F "source=$src" "$@" 2>/dev/null || echo 000)
  case "$code" in
    2*) ;;
    401) printf '\\n'; die "Token expired. Grab a fresh command at $SITE/app" ;;
    *) FAILED=$((FAILED + n)) ;;
  esac
  DONE=$((DONE + n)); bar
}

FAILED=0; CUR=""; COUNT=0
bar
set --
while IFS="$TAB" read -r SRC FILE; do
  if { [ "$SRC" != "$CUR" ] || [ "$COUNT" -ge 4 ]; } && [ "$COUNT" -gt 0 ]; then
    upload "$CUR" "$@"; set --; COUNT=0
  fi
  CUR=$SRC
  set -- "$@" -F "file=@\\"$FILE\\";type=application/x-ndjson"
  COUNT=$((COUNT + 1))
done < "$LIST"
[ "$COUNT" -gt 0 ] && upload "$CUR" "$@"
printf '\\n\\n'

say "embedding your entire personality…"
FIN=$(curl -sS -X POST "$INGEST" -H 'Content-Type: application/json' \\
  -d "{\\"action\\":\\"finish\\",\\"token\\":\\"$TOKEN\\",\\"job\\":\\"$JOB\\"}" 2>/dev/null)
CHUNKS=$(printf '%s' "$FIN" | sed -n 's/.*"chunks":\\([0-9]*\\).*/\\1/p')
[ "$FAILED" -gt 0 ] && say "$FAILED sessions were too weird to absorb. we'll pretend that didn't happen."
ok "synced. \${CHUNKS:-your} memories stored. you are now optional."
printf '\\n  %sgo ask your brain → %s/app%s\\n\\n' "$D" "$SITE" "$R"
`;

export async function GET(request: Request, ctx: RouteContext<"/s/[token]">) {
  const { token } = await ctx.params;
  if (!/^[a-z0-9]{6,64}$/i.test(token)) {
    return new Response("echo 'Invalid Brainiac token. Get a fresh command from the app.'\n", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? new URL(request.url).origin;
  const ingest = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/ingest`;
  return new Response(script(token, ingest, site), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
