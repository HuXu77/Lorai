#!/bin/zsh
# Browser tests with short output. Full log: .checks/e2e.log
#   scripts/e2e.sh [files] [playwright options]     own dev server on a free port, or E2E_PORT / E2E_URL
# No videos (a fifth faster); failures still leave a screenshot in test-results/.
# First argument --debug-page: only the tests that need the debug page or debug buttons; --no-debug-page: all others.
cd "$(dirname "$0")/.." && mkdir -p .checks
[ -n "$E2E_URL$E2E_PORT" ] || export E2E_PORT=3459
needs_debug='Complex Card Scenarios|Start of Turn @triggered'
case "$1" in
    --debug-page) shift; set -- -g "$needs_debug" "$@" ;;
    --no-debug-page) shift; set -- --grep-invert "$needs_debug" "$@" ;;
esac
E2E_NO_VIDEO=1 npx playwright test --workers=4 --reporter=line "$@" > .checks/e2e.log 2>&1; code=$?
sed 's/\x1b\[[0-9;]*[A-Za-z]//g' .checks/e2e.log | awk '/^ +[0-9]+\) \[|^ +[0-9]+ (passed|failed|skipped|flaky)/{p=1} p' \
    | grep -aE "^ +[0-9]+\) |Error:|Locator:|waiting for|^ +> +[0-9]+ \||^ +[0-9]+ (passed|failed|skipped|flaky)" | cut -c1-190 | head -60
exit $code
