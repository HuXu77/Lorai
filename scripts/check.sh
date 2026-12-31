#!/bin/zsh
# Every check a change needs before it is merged, with short output. Full logs: .checks/
#   scripts/check.sh [seed]        types, lint, all unit tests, 300 random games
#   scripts/check.sh quick <test files or folders>   types and those tests only
cd "$(dirname "$0")/.." && mkdir -p .checks && rm -f .checks/failed .checks/{types,lint,tests,tests1,tests2,tests3,games}.log
run() { local n=$1; shift; "$@" > .checks/$n.log 2>&1 || { echo "FAILED: $n"; touch .checks/failed; } }
run types npx tsc --noEmit -p . &
if [ "$1" = quick ]; then
    shift; run tests npx vitest run --maxWorkers=2 "$@" &
else
    run lint npx next lint --quiet &
    for i in 1 2 3; do run tests$i npx vitest run --maxWorkers=1 --shard=$i/3 & done
    RANDOM_GAMES=300 RANDOM_GAMES_SEED=${1:-$RANDOM} run games npx vitest run --maxWorkers=1 src/tests/engine/random-games.test.ts &
fi
wait
grep -ahE "^.{0,12}  Tests|FAIL |AssertionError" .checks/tests*.log | sort -u | cut -c1-240 | head -30
grep -ah "random games:" .checks/games.log 2>/dev/null
head -8 .checks/types.log; [ -f .checks/lint.log ] && grep -aE "Error" .checks/lint.log | head -8
git checkout -q -- docs/ability_inventory.md parser-failures.json 2>/dev/null
[ ! -e .checks/failed ] && echo "all passed"
