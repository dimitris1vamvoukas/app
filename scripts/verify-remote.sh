#!/usr/bin/env bash
# Verifies that the local repository and GitHub hold exactly the same code, and that a fresh clone from GitHub
# installs and passes the full check (typecheck, lint, format, unit, build, e2e).
#
# Usage: npm run verify:remote            (full: compare + fresh clone + npm run check)
#        npm run verify:remote -- --quick (compare only)
set -euo pipefail

BRANCH="$(git rev-parse --abbrev-ref HEAD)"
REMOTE_URL="$(git remote get-url origin)"
CHECK_DIR=".data/remote-check"

echo "== 1/3 Local working tree is clean"
if [ -n "$(git status --porcelain)" ]; then
  git status --short
  echo "FAIL: uncommitted or untracked changes. Commit (or stash) them first." >&2
  exit 1
fi
echo "ok"

echo "== 2/3 Local HEAD matches GitHub ($BRANCH)"
LOCAL_SHA="$(git rev-parse HEAD)"
REMOTE_SHA="$(git ls-remote origin "refs/heads/$BRANCH" | cut -f1)"
if [ -z "$REMOTE_SHA" ]; then
  echo "FAIL: branch $BRANCH does not exist on GitHub. Push it first." >&2
  exit 1
fi
if [ "$LOCAL_SHA" != "$REMOTE_SHA" ]; then
  git fetch -q origin "$BRANCH" || true
  echo "FAIL: local $LOCAL_SHA != GitHub $REMOTE_SHA" >&2
  echo "  ahead/behind (local...github): $(git rev-list --left-right --count "HEAD...FETCH_HEAD" 2>/dev/null || echo unknown)" >&2
  exit 1
fi
echo "ok: both at $LOCAL_SHA"

if [ "${1:-}" = "--quick" ]; then
  exit 0
fi

echo "== 3/3 Fresh clone from GitHub passes npm run check"
if [ -d "$CHECK_DIR/.git" ]; then
  git -C "$CHECK_DIR" fetch -q --depth 1 origin "$BRANCH"
  git -C "$CHECK_DIR" checkout -q --force --detach FETCH_HEAD
  git -C "$CHECK_DIR" clean -q -fdx
else
  mkdir -p "$(dirname "$CHECK_DIR")"
  git clone -q --depth 1 --branch "$BRANCH" "$REMOTE_URL" "$CHECK_DIR"
fi
CLONE_SHA="$(git -C "$CHECK_DIR" rev-parse HEAD)"
if [ "$CLONE_SHA" != "$LOCAL_SHA" ]; then
  echo "FAIL: fresh clone is at $CLONE_SHA, expected $LOCAL_SHA" >&2
  exit 1
fi
# The clone must not depend on anything that only exists locally (ignored files, build output, node_modules).
(cd "$CHECK_DIR" && npm ci --no-audit --no-fund && npm audit --audit-level=high && npm run check)
echo "ok: fresh clone of $CLONE_SHA passes"
