#!/bin/zsh
# The whole browser suite against a finished production build (faster than the dev server, and what gets deployed).
#   scripts/e2e-build.sh <folder with the build> [playwright options]
# Tests that need the debug page or debug buttons fail here; run those with scripts/e2e.sh.
here=${0:A:h}; build=$1; shift; export E2E_PORT=${E2E_PORT:-3458}
(cd $build && exec node node_modules/next/dist/bin/next start -p $E2E_PORT > /dev/null 2>&1) & server=$!
trap "kill $server 2>/dev/null" EXIT
for i in {1..30}; do curl -sf -o /dev/null localhost:$E2E_PORT/game && break; sleep 1; done
$here/e2e.sh --workers=8 "$@"
