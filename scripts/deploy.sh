#!/bin/zsh
# Deploy: the push checks, the few browser tests that need the debug page, push main, then a few tests on the live site.
# Stops at the first failure.
#   scripts/deploy.sh <file with the debug page, src/app/debug/ui/page.tsx>
# A Mac that sleeps halfway makes tests time out: stay awake while this runs (with the lid closed, on power only).
[ "$LORAI_AWAKE" ] || ! command -v caffeinate >/dev/null || LORAI_AWAKE=1 exec caffeinate -ims "$0" "$@"
here=${0:A:h}; cd $here/..; set -e
site=https://lorai-self.vercel.app
fail() { echo "STOPPED: $1"; exit 1; }
[ -z "$(git status --porcelain)" ] || fail "uncommitted changes"
main=$(git worktree list --porcelain | awk '/^worktree /{w=$2} /^branch refs\/heads\/main$/{print w}')

git fetch -q origin
[ "$(git rev-list --count HEAD..origin/main)" = 0 ] || fail "origin/main has commits that are not here"
$here/push-check.sh || fail "push checks"
mkdir -p src/app/debug/ui && cp $1 src/app/debug/ui/page.tsx
$here/e2e.sh --debug-page && ok=1 || ok=
rm -r src/app/debug/ui; rm -rf .next/types/app/debug/ui
[ $ok ] || fail "browser tests on the dev server"

git -C $main merge -q --ff-only $(git rev-parse HEAD)
git -C $main push -q origin main # the pre-push hook finds the commit already passed
echo "pushed $(git rev-parse --short HEAD)"
for i in {1..60}; do
    state=$(gh api repos/HuXu77/Lorai/commits/$(git rev-parse HEAD)/status -q .state)
    [ "$state" = pending ] || break; sleep 10
done
[ "$state" = success ] || fail "deployment: $state"
E2E_URL=$site $here/e2e.sh ui/card- mechanics/ink-drops mechanics/between-zones mechanics/lasting-effects optional-prompts on-quest || fail "live site"
echo deployed
