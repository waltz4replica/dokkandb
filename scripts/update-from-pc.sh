#!/bin/bash
# Linux version of scripts/update-from-pc.ps1: reads tier list, events, banners and news and uploads them to GitHub.
# systemd runs it every 3 hours and at startup through "dokkandb-actualizar.timer" (created by scripts/install-task.sh).
# It works in its own copy of the "main" branch (~/.local/share/dokkandb/data-main), so it never
# touches the folder you work in, whatever branch (main, beta…) you have open there.
set -uo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
work="$HOME/.local/share/dokkandb/data-main"
log="$repo/logs/update.log"
mkdir -p "$repo/logs"
log() { echo "$(date '+%F %T')  $*" >> "$log"; }
fail() { log "ERROR: $*"; exit 1; }

log Start
cd "$repo" || fail "no existe $repo"
git fetch --quiet origin || fail "git fetch"
if [ ! -d "$work/.git" ] && [ ! -f "$work/.git" ]; then
  mkdir -p "$(dirname "$work")"
  git worktree prune
  git worktree add --detach "$work" origin/main >/dev/null 2>&1 || fail "git worktree add"
  log "Created work copy in $work"
fi
cd "$work" || fail "no existe $work"
git reset --hard --quiet origin/main || fail "git reset"
out=$(node scripts/scrape.mjs 2>&1) || fail "scrape: $(echo "$out" | tr '\n' '|')"
log "$(echo "$out" | paste -sd'|' | sed 's/|/ | /g')"
# Stages, bosses and missions of the Challenge events (a few pages per run; a failure here doesn't stop the upload).
out=$(node scripts/scrape-events.mjs 2>&1)
log "$(echo "$out" | paste -sd'|' | sed 's/|/ | /g')"

if [ -n "$(git status --porcelain -- data/)" ]; then
  git add data/
  git -c user.name=waltz4replica -c user.email=244011484+waltz4replica@users.noreply.github.com \
    commit --quiet -m 'Datos actualizados desde el PC: tier list, eventos, banners y noticias' || fail "git commit"
  if ! git push --quiet origin HEAD:main 2>/dev/null; then
    # The GitHub job pushed first: put our commit on top of theirs and try once more.
    git fetch --quiet origin && git rebase --quiet origin/main && git push --quiet origin HEAD:main || fail "git push"
  fi
  log "Uploaded to GitHub"
else
  log "No changes"
fi

# Keep the log small.
if [ "$(wc -l < "$log")" -gt 500 ]; then tail -n 300 "$log" > "$log.tmp" && mv "$log.tmp" "$log"; fi
