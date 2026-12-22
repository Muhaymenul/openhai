#!/bin/sh
# One private job queue, fixed inputs and outputs. No Docker socket or host command hooks.
set -eu
umask 077
export PGUSER=jiaoyan PGDATABASE=jiaoyan PGHOST=db PGCONNECT_TIMEOUT=5
sql() { psql -X -w -qAt -v ON_ERROR_STOP=1 -c "$1"; }
while [ "$(sql "SELECT count(*) FROM pg_namespace WHERE nspname='openhai_identity'")" != 1 ]; do sleep 4; done
sql "CREATE TABLE IF NOT EXISTS openhai_identity.snapshots (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  status text NOT NULL DEFAULT 'idle' CHECK(status IN ('idle','pending','running','success','failed')),
  heartbeat timestamptz NOT NULL DEFAULT now(), changed timestamptz
);
INSERT INTO openhai_identity.snapshots(singleton) VALUES(true) ON CONFLICT DO NOTHING;
UPDATE openhai_identity.snapshots SET status='failed',changed=now() WHERE status='running';"
tmp=
cleanup() {
  case "$tmp" in
    /snapshots/.writing-??????)
      rm -f "$tmp/database.dump" "$tmp/documents.tar" "$tmp/sessions.tar" "$tmp/SHA256SUMS"
      rmdir "$tmp" 2>/dev/null || :
      ;;
  esac
  tmp=
}
trap cleanup EXIT
trap 'exit 1' TERM INT
snapshot() {
  name=$(date -u +%Y%m%dT%H%M%SZ)
  tmp=$(mktemp -d /snapshots/.writing-XXXXXX) || return 1
  # Do not fill the last 1 GiB of the data disk, or touch a previous snapshot.
  free=$(df -Pk /snapshots | awk 'END {print $4}')
  needed=$(du -sk /papers /sessions | awk '{s+=$1} END {print s+1048576}')
  dbsize=$(sql "SELECT pg_database_size(current_database())/1024")
  if [ "$free" -ge "$((needed + dbsize))" ] && [ ! -e "/snapshots/$name" ] &&
    pg_dump -w -Fc --exclude-table-data=openhai_identity.sessions -f "$tmp/database.dump" &&
    pg_restore -l "$tmp/database.dump" >/dev/null &&
    tar -cf "$tmp/documents.tar" -C /papers . &&
    tar -cf "$tmp/sessions.tar" -C /sessions . &&
    (cd "$tmp" && sha256sum database.dump documents.tar sessions.tar > SHA256SUMS && sha256sum -c SHA256SUMS) &&
    mv "$tmp" "/snapshots/$name"; then
    tmp=
    echo "snapshot complete $name"
    return 0
  fi
  # Remove only this failed write. Published backups remain under operator control.
  cleanup
  return 1
}
while :; do
  state=$(sql "UPDATE openhai_identity.snapshots SET heartbeat=now(),
    status=CASE WHEN status='pending' THEN 'running' ELSE status END
    WHERE singleton RETURNING status")
  if [ "$state" = running ]; then
    result=failed
    if snapshot; then result=success; fi
    sql "UPDATE openhai_identity.snapshots SET status='$result',changed=now(),heartbeat=now() WHERE singleton"
  fi
  sleep 8
done
