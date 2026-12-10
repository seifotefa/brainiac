// GET /s/<token> → a POSIX shell script that ships Claude Code + Codex history and Markdown notes to the brain.

const script = (token: string, ingest: string, site: string) => `#!/bin/sh
# Brainiac sync script. Reads ~/.claude/projects and ~/.codex/sessions and
# uploads the newest 200 session logs (<2MB each) to your brain. Also uploads the
# newest 300 Markdown notes (<1MB each) from your Obsidian vaults and from any
# folders you name: curl … | sh -s -- ~/notes ~/docs  (or BRAINIAC_NOTES=~/a:~/b).
# Nothing else.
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
trap 'rm -f "$LIST" "$LIST.all" "$LIST.notes" "$LIST.roots"' EXIT INT TERM

mtime() {
  m=$(stat -f %m "$1" 2>/dev/null) || m=""
  case "$m" in ''|*[!0-9]*) m=$(stat -c %Y "$1" 2>/dev/null || echo 0) ;; esac
  printf '%s' "$m"
}

collect() {
  [ -d "$1" ] || return 0
  find "$1" -type f -name '*.jsonl' -size -2048k 2>/dev/null | while IFS= read -r f; do
    printf '%s\\t%s\\t%s\\n' "$(mtime "$f")" "$2" "$f"
  done
}

# Markdown notes under $1, uploaded as <folder name>/<path inside it>.
notes() {
  root=\${1%/}
  [ -d "$root" ] || return 0
  top=$(basename "$root" | tr -d '"\\\\')
  find "$root" -mindepth 1 \\( -type d \\( -name '.*' -o -name node_modules \\) -prune \\) -o \\
    -type f \\( -name '*.md' -o -name '*.markdown' \\) -size -1024k -print 2>/dev/null | while IFS= read -r f; do
    case "$f" in *'"'*) continue ;; esac
    printf '%s\\tnotes\\t%s\\t%s/%s\\n' "$(mtime "$f")" "$f" "$top" "$(printf '%s' "\${f#"$root"/}" | tr -d '"\\\\')"
  done
}

# Note folders: every Obsidian vault (from obsidian.json), BRAINIAC_NOTES, and the script's args.
vaults() {
  for cfg in "$HOME/Library/Application Support/obsidian/obsidian.json" "\${XDG_CONFIG_HOME:-$HOME/.config}/obsidian/obsidian.json"; do
    [ -f "$cfg" ] && grep -o '"path":"[^"]*"' "$cfg" | sed 's/^"path":"//; s/"$//; s#\\\\/#/#g'
  done
  printf '%s\\n' "\${BRAINIAC_NOTES:-}" | tr ':' '\\n'
  for d in "$@"; do printf '%s\\n' "$d"; done
}

say "scanning your machine (politely)…"
{ collect "$HOME/.claude/projects" claude_code; collect "\${CODEX_HOME:-$HOME/.codex}/sessions" codex; } > "$LIST.all"
sort -rn "$LIST.all" | head -n 200 | cut -f2- | sort -s -t "$TAB" -k1,1 > "$LIST"
vaults "$@" | sed '/^$/d' | sort -u > "$LIST.roots"
while IFS= read -r d; do notes "$d"; done < "$LIST.roots" > "$LIST.notes"
# Newest 300 notes, one copy each even if folders overlap. Columns: src, file, upload name, mtime.
sort -t "$TAB" -k3,3 -u "$LIST.notes" | sort -rn | head -n 300 | awk -F "$TAB" -v OFS="$TAB" '{ print $2, $3, $4, $1 }' >> "$LIST"

CLAUDE=$(grep -c "^claude_code$TAB" "$LIST" 2>/dev/null || true); CLAUDE=\${CLAUDE:-0}
CODEX=$(grep -c "^codex$TAB" "$LIST" 2>/dev/null || true); CODEX=\${CODEX:-0}
NOTES=$(grep -c "^notes$TAB" "$LIST" 2>/dev/null || true); NOTES=\${NOTES:-0}
TOTAL=$((CLAUDE + CODEX + NOTES))

say "found $CLAUDE Claude Code sessions"; nap
say "found $CODEX Codex sessions"; nap
if [ "$NOTES" -gt 0 ]; then say "found $NOTES notes. you do write things down."; else say "no notes found $D(Obsidian vaults are automatic; add folders with: sh -s -- ~/notes)$R"; fi; nap
[ "$TOTAL" -gt 0 ] || die "Nothing found. Have you tried actually using an AI? Then run this again."

say "judging your variable names…"; nap 0.6
JMIW=$(grep -v "^notes$TAB" "$LIST" | cut -f2 | tr '\\n' '\\0' | xargs -0 grep -ohi "just make it work" 2>/dev/null | wc -l | tr -d ' ')
if [ "\${JMIW:-0}" -gt 0 ]; then say "found $JMIW times you said 'just make it work'"; else say "you never said 'just make it work'. suspicious."; fi
nap

RESP=$(curl -sS -X POST "$INGEST" -H 'Content-Type: application/json' \\
  -d "{\\"action\\":\\"start\\",\\"token\\":\\"$TOKEN\\",\\"claude\\":$CLAUDE,\\"codex\\":$CODEX,\\"notes\\":$NOTES}") || die "Couldn't reach the brain. Check your internet, human."
JOB=$(printf '%s' "$RESP" | sed -n 's/.*"job":"\\([^"]*\\)".*/\\1/p')
[ -n "$JOB" ] || die "The brain said no: $RESP (token expired? grab a fresh command at $SITE/app)"

printf '\\n'
DONE=0
bar() {
  w=28; f=$((DONE * w / TOTAL)); e=$((w - f))
  fill=$(printf '%*s' "$f" '' | tr ' ' '#'); empty=$(printf '%*s' "$e" '' | tr ' ' '.')
  printf '\\r  %s%s%s%s%s  %s/%s absorbed ' "$G" "$fill" "$D" "$empty" "$R" "$DONE" "$TOTAL"
}

upload() {
  src=$1; n=$2; shift 2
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
while IFS="$TAB" read -r SRC FILE NAME MT; do
  MAXB=4; [ "$CUR" = notes ] && MAXB=10
  if { [ "$SRC" != "$CUR" ] || [ "$COUNT" -ge "$MAXB" ]; } && [ "$COUNT" -gt 0 ]; then
    upload "$CUR" "$COUNT" "$@"; set --; COUNT=0
  fi
  CUR=$SRC
  if [ "$SRC" = notes ]; then
    set -- "$@" -F "file=@\\"$FILE\\";filename=\\"$NAME\\";type=text/markdown" --form-string "path=$NAME" --form-string "mtime=$MT"
  else
    set -- "$@" -F "file=@\\"$FILE\\";type=application/x-ndjson"
  fi
  COUNT=$((COUNT + 1))
done < "$LIST"
[ "$COUNT" -gt 0 ] && upload "$CUR" "$COUNT" "$@"
printf '\\n\\n'

say "embedding your entire personality…"
FIN=$(curl -sS -X POST "$INGEST" -H 'Content-Type: application/json' \\
  -d "{\\"action\\":\\"finish\\",\\"token\\":\\"$TOKEN\\",\\"job\\":\\"$JOB\\"}" 2>/dev/null)
CHUNKS=$(printf '%s' "$FIN" | sed -n 's/.*"chunks":\\([0-9]*\\).*/\\1/p')
[ "$FAILED" -gt 0 ] && say "$FAILED files were too weird to absorb. we'll pretend that didn't happen."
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
