#!/bin/zsh
# Which cards parse differently from another commit (default: main)?
#   scripts/parse-diff.sh [commit]           names only
#   scripts/parse-diff.sh [commit] "<name>"  also what changed, for the cards whose name contains it
cd "$(dirname "$0")/.." && mkdir -p .checks
base=$(git rev-parse "${1:-main}") || exit 1
dump() { PARSE_DUMP=$PWD/.checks/$1 npx vitest run --maxWorkers=1 src/tests/engine/parse-dump.test.ts > .checks/dump.log 2>&1 || { tail -20 .checks/dump.log; exit 1; } }
if [ ! -s .checks/parse-$base ]; then
    old=.checks/old && rm -rf $old && mkdir -p $old && git archive $base src allCards.json package.json tsconfig.json vitest.config.ts | tar -x -C $old
    cp src/tests/engine/parse-dump.test.ts $old/src/tests/engine/ && ln -s "$(realpath node_modules)" $old/node_modules
    (cd $old && PARSE_DUMP=$OLDPWD/.checks/parse-$base npx vitest run --maxWorkers=1 src/tests/engine/parse-dump.test.ts > ../dump.log 2>&1) || { tail -20 .checks/dump.log; exit 1; }
    rm -rf $old
fi
dump parse-now
python3 - .checks/parse-$base .checks/parse-now "$2" <<'PY'
import sys
old, new = (dict(l.rstrip('\n').split('\t', 1) for l in open(f)) for f in sys.argv[1:3])
changed = [n for n in new if old.get(n) != new[n]]
print(len(changed), 'cards parse differently')
want = sys.argv[3].lower()
for name in sorted(changed):
    if not want: print(' ', name)
    elif want in name.lower(): print(f'{name}\n  - {old.get(name)}\n  + {new[name]}')
PY
