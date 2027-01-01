#!/bin/zsh
# Deploy: the browser suite against a production build of this commit, then push main, then a few tests on the live site.
# Stops at the first failure. Run scripts/check.sh before it.
#   scripts/deploy.sh <clean clone with the build of HEAD> <file with the debug page, src/app/debug/ui/page.tsx>
here=${0:A:h}; cd $here/..; set -e
DEV='Complex Card Scenarios|Start of Turn @triggered' # need the debug page or debug buttons
site=https://lorai-self.vercel.app
fail() { echo "STOPPED: $1"; exit 1; }
[ -z "$(git status --porcelain)" ] || fail "uncommitted changes"
[ "$(git -C $1 rev-parse HEAD)" = "$(git rev-parse HEAD)" ] || fail "the build is of another commit"
main=$(git worktree list --porcelain | awk '/^worktree /{w=$2} /^branch refs\/heads\/main$/{print w}')

$here/e2e-build.sh $1 --grep-invert "$DEV" || fail "browser tests"
mkdir -p src/app/debug/ui && cp $2 src/app/debug/ui/page.tsx
$here/e2e.sh -g "$DEV" && ok=1 || ok=
rm -r src/app/debug/ui; rm -rf .next/types/app/debug/ui
[ $ok ] || fail "browser tests on the dev server"

git fetch -q origin
[ "$(git rev-list --count HEAD..origin/main)" = 0 ] || fail "origin/main has commits that are not here"
git diff origin/main..HEAD --name-only | grep -E '(^|/)\.env|debug/ui' && fail "files that must not be published"
git diff origin/main..HEAD | grep -qaE '^\+.*(AIza[0-9A-Za-z_-]{20}|sk-[A-Za-z0-9]{20}|ghp_[A-Za-z0-9]{20})' && fail "something that looks like a key"
git -C $main merge -q --ff-only $(git rev-parse HEAD)
git -C $main push -q origin main && echo "pushed $(git rev-parse --short HEAD)"
for i in {1..60}; do
    state=$(gh api repos/HuXu77/Lorai/commits/$(git rev-parse HEAD)/status -q .state)
    [ "$state" = pending ] || break; sleep 10
done
[ "$state" = success ] || fail "deployment: $state"
E2E_URL=$site $here/e2e.sh ui/card- mechanics/ink-drops mechanics/between-zones mechanics/lasting-effects optional-prompts on-quest || fail "live site"
echo deployed
