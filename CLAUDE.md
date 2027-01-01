# Lorai

Disney Lorcana engine and simulator (TypeScript, Next.js 14, vitest, Playwright). Progress and open work: `docs/roadmap.md` (long: grep for the item, don't read it whole).

## Tools: use these, don't write one-off scripts
- `scripts/check.sh quick <tests>` while working; `scripts/check.sh` once, before finishing (about 3 minutes).
- `scripts/parse-diff.sh [commit] ["card name"]`: which cards parse differently, and how.
- `scripts/e2e.sh <files>`: browser tests with short output. `E2E_URL=<site>` tests a deployed site.
- `scripts/push-check.sh`: build, `check.sh` and the browser suite on a clean copy of the commit (about 10 minutes). The pre-push hook runs it for `main`; a commit that passed isn't tested again. Hook missing? See the top of `.githooks/pre-push`.
- `scripts/deploy.sh <debug page>`: push checks, push, live tests; stops at the first failure. Never `--no-verify`.
- `scripts/unplayed.py 55`: the next older cards no play test names, with their text.
- Playing real cards in a test: `src/tests/engine/conditions/turn-history-game.ts`.
- Pictures of a new set: `npx ts-node -T src/scripts/download-images.ts --set 14 --variant full`.
- Card text: `allCards.json` is 10+ MB. Query it with a one-line python or node command; never print or read it whole.

## Rules
- The printed text in `allCards.json` is the authority. Fix by wording, never by card name.
- Extend `parsers/*` (`whole-bodies`, `steps`, `outcome-parser`, `chosen-cards`, `character-changes`, `static-bodies`, `triggered/event-clause`) or `conditions/*` before adding an effect type. Delete branches a change makes dead.
- Guards (`src/tests/engine/*guard*`) may only shrink. Never weaken a test to pass.
- The UI holds copies of cards and players: compare by `instanceId`.
- Only React hooks may be named `use…`; anything else fails the production build.
- Pushing `main` deploys to production. The repository is public: no keys, never read or print `.env*`, never list processes with their environment.

## Saving tokens
- Put related reads in one command and cap the output (`| head`, `cut -c1-200`).
- Add cases to an existing table-driven test before making a new file. No throwaway probe files.
- Reports: results and open points only.
