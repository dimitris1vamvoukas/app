#!/usr/bin/env bash
# End-of-phase routine: full check → commit → push → verify that GitHub matches and a fresh clone passes.
# Stops at the first failure, so nothing is committed or pushed unless `npm run check` passes.
#
# Usage: npm run ship -- "Commit subject" ["Commit body"]
set -euo pipefail

SUBJECT="${1:?usage: npm run ship -- \"Commit subject\" [\"body\"]}"
BODY="${2:-}"
TRAILERS="${SHIP_TRAILERS:-}"

echo "== npm audit"
npm audit --audit-level=high
echo "== npm run check"
npm run check

if [ -z "$(git status --porcelain)" ]; then
  echo "Nothing to commit."
else
  git add -A
  MSG="$SUBJECT"
  [ -n "$BODY" ] && MSG="$MSG"$'\n\n'"$BODY"
  [ -n "$TRAILERS" ] && MSG="$MSG"$'\n\n'"$TRAILERS"
  git commit -q -m "$MSG"
fi

BRANCH="$(git rev-parse --abbrev-ref HEAD)"
echo "== git push origin $BRANCH"
git -c push.negotiate=true push -q origin "$BRANCH"

echo "== verify local == GitHub and fresh clone passes"
bash scripts/verify-remote.sh
