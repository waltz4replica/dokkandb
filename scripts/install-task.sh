#!/bin/bash
# Linux version of scripts/install-task.ps1: creates (or replaces) the systemd user timer that runs
# update-from-pc.sh every 3 hours (00:10, 03:10, …) and 2 minutes after startup. If the PC was off,
# it catches up when it starts. Runs as your user; needs Git, Node.js and `gh auth login` + `gh auth setup-git`.
# Remove it with:  systemctl --user disable --now dokkandb-actualizar.timer
set -euo pipefail
script="$(cd "$(dirname "$0")" && pwd)/update-from-pc.sh"
dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$dir"

cat > "$dir/dokkandb-actualizar.service" <<UNIT
[Unit]
Description=DokkanDB: sube tier list, eventos y banners a GitHub
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
ExecStart=$script
TimeoutStartSec=10min
UNIT

cat > "$dir/dokkandb-actualizar.timer" <<'UNIT'
[Unit]
Description=DokkanDB: actualizar datos cada 3 horas y al iniciar sesión

[Timer]
OnStartupSec=2min
OnCalendar=*-*-* 00/3:10:00
Persistent=true

[Install]
WantedBy=timers.target
UNIT

systemctl --user daemon-reload
systemctl --user enable --now dokkandb-actualizar.timer
systemctl --user list-timers --no-pager dokkandb-actualizar.timer
