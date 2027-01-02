#!/bin/zsh
# Everything a commit must pass before it goes to production. The pre-push hook runs it; it can also be run by hand.
#   scripts/push-check.sh [commit] [commit that is live now]
# Tests the commit itself in a clean copy, so uncommitted or ignored files can't hide a problem:
# production build, scripts/check.sh, browser tests against that build. A commit that passed is not tested again.
# A Mac that sleeps halfway makes tests time out: stay awake while this runs (with the lid closed, on power only).
[ "$LORAI_AWAKE" ] || ! command -v caffeinate >/dev/null || LORAI_AWAKE=1 exec caffeinate -ims "$0" "$@"
cd ${0:A:h}/.. && top=$PWD
commit=$(git rev-parse --verify -q "${1:-HEAD}^{commit}") || { echo "no such commit: $1"; exit 1; }
live=$(git rev-parse --verify -q "${2:-origin/main}^{commit}" || git rev-parse --verify -q origin/main) || { echo "run git fetch first"; exit 1; }
repo=$(git rev-parse --path-format=absolute --git-common-dir)
unset $(git rev-parse --local-env-vars) # git sets these for hooks; they would point the copy at this repository
cache=~/.cache/lorai-push-check copy=~/.cache/lorai-push-check/copy
fail() { echo "NOT PUSHED: $1"; exit 1; }
step() { echo "[$(date +%H:%M:%S)] $1"; }
mkdir -p $cache && touch $cache/lock $cache/passed
zmodload zsh/system && zsystem flock $cache/lock || fail "could not lock $cache" # one at a time

git diff $live $commit --name-only --diff-filter=d | grep -E '(^|/)\.env|debug/ui' && fail "files that must not be published"
git diff $live $commit | grep -qaE '^\+.*(AIza[0-9A-Za-z_-]{20}|sk-[A-Za-z0-9]{20}|ghp_[A-Za-z0-9]{20})' && fail "something that looks like a key"
git diff --quiet $live $commit -- . ':(exclude)*.md' && { echo "only documents changed: nothing to test"; exit 0; }
grep -qx $commit $cache/passed && { echo "${commit:0:7} already passed"; exit 0; }

step "checking ${commit:0:7} in a clean copy, about 10 minutes"
[ -d $copy/.git ] || git clone -q --no-checkout $repo $copy || fail "could not make the copy"
cd $copy && git fetch -q $repo $commit && git checkout -qf --detach $commit && git clean -fdq || fail "could not check out the commit"
mkdir -p .checks
if ! cmp -s package-lock.json node_modules/.installed-lock; then
    step "installing packages"
    npm ci --no-audit --no-fund > .checks/install.log 2>&1 || { tail -15 .checks/install.log; fail "npm ci"; }
    cp package-lock.json node_modules/.installed-lock
fi
step "production build"
npm run build > .checks/build.log 2>&1 || { tail -25 .checks/build.log; fail "production build"; }
step "types, lint, unit tests, random games"
scripts/check.sh || fail "checks (logs: $copy/.checks)"
step "browser tests against the build"
scripts/e2e-build.sh $copy --no-debug-page || fail "browser tests (log: $copy/.checks/e2e.log)"
echo $commit >> $cache/passed
step "all passed"
