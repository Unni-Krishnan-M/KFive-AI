#!/usr/bin/env bash
# Restore only generated fixtures into fresh, network-isolated containers.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
backend_image=${KFIVE_FIXTURE_BACKEND_IMAGE:-kfive-ai-backend:workflow-project-admission-20261216}
archive_dir=$(mktemp -d)
containers=()
cleanup() {
  local index
  for (( index=${#containers[@]}-1; index>=0; index-- )); do
    docker stop --time 5 "${containers[index]}" >/dev/null || true
  done
  rm -rf -- "$archive_dir"
}
trap cleanup EXIT
for role in source target; do
  mongo=$(docker run -d --rm --pull never --network none --tmpfs /data/db:rw,size=512m \
    --tmpfs /data/configdb:rw,size=16m mongo:7 --bind_ip 127.0.0.1 --wiredTigerCacheSizeGB 0.25)
  containers+=("$mongo")
  files="$archive_dir/$role-files"
  mkdir "$files"
  api=(docker run --rm --pull never --network "container:$mongo" --read-only --cap-drop ALL
    --security-opt no-new-privileges --memory 768m --memory-swap 768m --cpus 2
    --user "$(id -u):$(id -g)"
    --mount "type=bind,src=$files,dst=/fixture"
    --mount "type=bind,src=$PWD/backend/dist,dst=/app/backend/dist,readonly"
    --mount "type=bind,src=$PWD/scripts,dst=/fixture-scripts,readonly")
  dbtool=(docker run --rm --pull never --network "container:$mongo" --tmpfs /data/db --tmpfs /data/configdb)
  if [[ $role == source ]]; then
    "${api[@]}" --entrypoint node "$backend_image" /fixture-scripts/verify-dataset-owner-quota.cjs --http-peers >&2
    "${api[@]}" --entrypoint node "$backend_image" /fixture-scripts/dataset-restore-snapshot.cjs --seed-project > "$archive_dir/source.json"
    database=$("${dbtool[@]}" --entrypoint mongosh mongo:7 --quiet --eval \
      'db.adminCommand({listDatabases:1}).databases.map(row=>row.name).filter(name=>/^dataset_quota_[a-f0-9]{24}$/.test(name)).join("")')
    [[ $database =~ ^dataset_quota_[a-f0-9]{24}$ ]]
    "${dbtool[@]}" --entrypoint mongodump mongo:7 --quiet --db "$database" --archive --gzip > "$archive_dir/mongodb.gz"
    tar -C "$files" -cf "$archive_dir/uploads.tar" .
  else
    "${dbtool[@]}" -i --entrypoint mongorestore mongo:7 --quiet --archive --gzip --stopOnError --nsInclude "$database.*" < "$archive_dir/mongodb.gz"
    tar -C "$files" -xf "$archive_dir/uploads.tar"
    "${api[@]}" --mount "type=bind,src=$archive_dir/source.json,dst=/tmp/source-snapshot.json,readonly" \
      --entrypoint node "$backend_image" /fixture-scripts/dataset-restore-snapshot.cjs --restored
  fi
done
