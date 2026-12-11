#!/bin/sh
set -eu

directory=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
resources="$directory/窗边番薯.app/Contents/Resources"
exec "$resources/runtime/node" "$resources/app/game/server.cjs" --open "$@"
