#!/bin/sh
# Run only inside the owned kfive-control-plane container, before pod creation.
# No persistent data or host-machine path is mounted or changed here.
set -eu
directory=/run/kfive-repository-importer
fail() { echo 'Unsafe kind repository socket directory; refusing provisioning.' >&2; exit 1; }
[ "$#" -eq 0 ] || { [ "$#" -eq 1 ] && [ "$1" = --install ]; } || fail
[ "$(id -u)" = 0 ] || fail
[ ! -L /run ] && [ -d /run ] || fail
if [ ! -e "$directory" ] && [ ! -L "$directory" ]; then
  mkdir -m 0700 "$directory"
  mount -t tmpfs -o size=1m,mode=0770,uid=10001,gid=10002,noexec,nosuid,nodev \
    kfive-repository-importer "$directory"
fi
[ ! -L "$directory" ] && [ -d "$directory" ] || fail
[ "$(stat -c '%u:%g:%a' "$directory")" = '10001:10002:770' ] || fail
[ "$(findmnt -rn -M "$directory" -o SOURCE)" = kfive-repository-importer ] || fail
[ "$(findmnt -rn -M "$directory" -o FSTYPE)" = tmpfs ] || fail
options=$(findmnt -rn -M "$directory" -o OPTIONS)
for required in noexec nosuid nodev size=1024k; do
  case ",$options," in *",$required,"*) ;; *) fail ;; esac
done
for entry in "$directory"/* "$directory"/.[!.]* "$directory"/..?*; do
  [ -e "$entry" ] || [ -L "$entry" ] || continue
  [ "$entry" = "$directory/importer.sock" ] || fail
  [ ! -L "$entry" ] && [ -S "$entry" ] || fail
  [ "$(stat -c '%u:%g:%a' "$entry")" = '10001:10002:660' ] || fail
done
echo 'kind repository socket directory verified'

# The caller supplies this exact script on stdin when installing. At boot the
# persisted copy runs without arguments and performs only the checks above.
if [ "${1:-}" = --install ]; then
  library=/usr/local/lib/kfive-repository-socket
  unit=/etc/systemd/system/kfive-repository-socket.service
  for parent in /usr /usr/local /usr/local/lib /etc /etc/systemd /etc/systemd/system; do
    [ ! -L "$parent" ] && [ -d "$parent" ] || fail
    [ "$(stat -c '%u' "$parent")" = 0 ] || fail
    mode=$(stat -c '%a' "$parent")
    [ "$((0$mode & 022))" -eq 0 ] || fail
  done
  if [ ! -e "$library" ] && [ ! -L "$library" ]; then
    mkdir -m 0700 "$library"
  fi
  [ ! -L "$library" ] && [ -d "$library" ] || fail
  [ "$(stat -c '%u:%g:%a' "$library")" = '0:0:700' ] || fail
  staging=$(mktemp -d "$library/staging.XXXXXX")
  trap 'rm -f "$staging/prepare.sh" "$staging/unit"; rmdir "$staging"' EXIT HUP INT TERM
  cat > "$staging/prepare.sh"
  [ -s "$staging/prepare.sh" ] || fail
  sh -n "$staging/prepare.sh"
  cat > "$staging/unit" <<'UNIT'
# Managed by KFive kind socket provisioning v1
[Unit]
Description=Guarded KFive importer socket tmpfs
After=local-fs.target
Before=kubelet.service

[Service]
Type=oneshot
ExecStart=/bin/sh /usr/local/lib/kfive-repository-socket/prepare.sh
RemainAfterExit=yes

[Install]
WantedBy=multi-user.target
UNIT
  # Never overwrite an unknown file, symlink, or previously modified installer.
  for pair in "prepare.sh:$library/prepare.sh" "unit:$unit"; do
    source=${pair%%:*}
    target=${pair#*:}
    if [ -e "$target" ] || [ -L "$target" ]; then
      [ ! -L "$target" ] && [ -f "$target" ] || fail
      [ "$(stat -c '%u:%g:%a' "$target")" = '0:0:600' ] || fail
      cmp -s "$staging/$source" "$target" || fail
    fi
  done
  for pair in "prepare.sh:$library/prepare.sh" "unit:$unit"; do
    source=${pair%%:*}
    target=${pair#*:}
    if [ ! -e "$target" ]; then
      install -m 0600 "$staging/$source" "$target"
    fi
  done
  systemctl daemon-reload
  systemctl enable kfive-repository-socket.service
  systemctl start kfive-repository-socket.service
  systemctl is-active --quiet kfive-repository-socket.service
fi
