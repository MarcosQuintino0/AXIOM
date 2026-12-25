#!/bin/sh
# Server side of the laboratory queue. Sent by `npm run lab`; do not edit on the server.
# tx DOCKER              called under flock: print the machine, then apply the reply.
# watch DOCKER ID NAME   stop the project of a slot that lost its sign of life.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
self="$here/$(basename "$0")"
cd "$here"
mkdir -p beats
mode=$1
docker=$2

# The queue only ever stops its own projects.
stop_project() {
  case $1 in fila-*) ;; *) return 0 ;; esac
  running=$($docker ps -q --filter "label=com.docker.compose.project=$1")
  [ -z "$running" ] || $docker stop $running >/dev/null
}

expired() {
  [ -f "beats/$1" ] && [ "$(date +%s)" -ge "$(cat "beats/$1")" ]
}

case $mode in
expire)
  if expired "$3"; then
    stop_project "$4"
    rm -f "beats/$3"
  fi
  ;;
watch)
  while [ -f "beats/$3" ]; do
    if expired "$3"; then flock -o -w 60 lock sh "$self" expire "$docker" "$3" "$4" || true; fi
    sleep 5
  done
  ;;
tx)
  echo "now $(date +%s)"
  echo "free $(awk '/^MemAvailable/ { print int($2 / 1024) }' /proc/meminfo)"
  running=$($docker ps -q)
  [ -z "$running" ] || $docker inspect --format "$3" $running | sed 's/^/container /'
  for file in beats/*; do
    [ ! -f "$file" ] || echo "beat ${file#beats/} $(cat "$file")"
  done
  [ ! -s state.json ] || echo "state $(cat state.json)"
  echo ready
  # A client that vanished must not keep the lock.
  timeout 30 cat >reply.tmp || exit 0
  # An interrupted connection must not apply half a decision.
  [ "$(tail -n 1 reply.tmp)" = commit ] || exit 0
  watched=""
  while read -r verb first second; do
    case $verb in
    stop) stop_project "$first" ;;
    drop) rm -f "beats/$first" ;;
    beat) echo "$second" >"beats/$first" ;;
    watch) watched="$watched $first:$second" ;;
    state)
      printf '%s\n' "$first${second:+ $second}" >state.tmp
      mv state.tmp state.json
      ;;
    esac
  done <reply.tmp
  for item in $watched; do
    setsid sh "$self" watch "$docker" "${item%%:*}" "${item#*:}" </dev/null >/dev/null 2>&1 &
  done
  echo done
  ;;
esac
