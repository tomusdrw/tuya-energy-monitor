#!/usr/bin/env bash
# Incident #1201. Set energy's deployment policy to Manual and wait for any
# live deploy or backup worker to finish before invoking --apply.
set -euo pipefail

die() { echo "$*" >&2; exit 1; }
mode=${1:---check}
[[ $# -le 1 && ( $mode == --check || $mode == --apply ) ]] || die 'Usage: bash recover-energy-smallbeast.sh [--check|--apply]'
[[ $(docker info --format '{{.Name}}') == smallbeast ]] || die 'Wrong Docker host'
previous=energy-previous
expected=52374a199110edab9241996ecfd63214ae347ea66badba0970c7b53e1b4aa7ca
inspect() { docker container inspect --format "$1" "$expected"; }
assert_idle() {
  local canonical writers
  canonical=$(docker ps -aq --filter 'name=^/energy$') || return 1
  writers=$(docker ps -q --filter volume=energy-data) || return 1
  [[ -z $canonical && -z $writers ]] || die 'energy exists or a running container has energy-data mounted'
  [[ $(inspect '{{.Name}} {{.State.Status}}') == "/$previous exited" ]] || die 'Expected the original stopped rollback container'
}

assert_idle
[[ $(inspect '{{index .Config.Labels "nori.service"}}') == energy ]] || die 'Unexpected service label'
[[ $(inspect '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Type}} {{.Name}}{{end}}{{end}}') == 'volume energy-data' ]] || die 'Unexpected /data mount'
docker volume inspect energy-data >/dev/null
image=$(inspect '{{.Image}}')
docker run --rm -i --pull=never --network none --read-only \
  --mount type=volume,source=energy-data,target=/data,readonly,volume-nocopy \
  --entrypoint /opt/tuya/bin/python "$image" - <<'PY'
import sqlite3
from pathlib import Path

with sqlite3.connect("file:/data/monitor.sqlite?mode=ro", uri=True) as db:
    if db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
        raise SystemExit("SQLite quick_check failed")
    version = db.execute("PRAGMA user_version").fetchone()[0]
    if version != 11 or version != int(Path("/data/.schema-before-deploy").read_text()):
        raise SystemExit(f"Unexpected schema version or marker: {version}")
print("SQLite quick_check OK; schema matches rollback version 11")
PY
if [[ $mode == --check ]]; then
  echo 'Checks passed. No change to energy.'
  exit 0
fi
assert_idle
docker rename "$expected" energy
docker start "$expected" >/dev/null
for ((attempt=1; attempt<=45; attempt++)); do
  if docker exec "$expected" node -e "fetch('http://127.0.0.1:3000/healthz',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))"; then
    code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 https://energy.todr.me/healthz) || code=unreachable
    [[ $code == 200 ]] || die "Local health OK; public health returned $code. Inspect proxy and TLS."
    echo 'Recovered energy. Local and public health checks passed.'
    exit 0
  fi
  sleep 2
done
die 'Local health check failed. Container retained as energy for inspection.'
