#!/usr/bin/env bash
# Builds the PayGuard demo repository with three branches:
#   main                      - a tiny Express shop with no payment code
#   feature/quick-checkout    - adds payment code with common mistakes (PayGuard flags it)
#   feature/safe-checkout     - adds the same features written safely (PayGuard passes it)
#
# Usage:  ./setup-demo-repo.sh <target-dir> [bitbucket-remote-url]
# If a remote URL is given, all three branches are pushed to it.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TARGET="${1:?usage: setup-demo-repo.sh <target-dir> [remote-url]}"
REMOTE="${2:-}"

if [ -e "$TARGET" ]; then
  echo "Refusing to overwrite existing path: $TARGET" >&2
  exit 1
fi

mkdir -p "$TARGET"
cd "$TARGET"
git init -q -b main
git config user.name  >/dev/null || git config user.name  "PayGuard Demo"
git config user.email >/dev/null || git config user.email "demo@payguard.invalid"

cp -R "$HERE/shop/base/." .
git add -A
git commit -q -m "Demo shop: health endpoint and order store"

git checkout -q -b feature/quick-checkout
cp -R "$HERE/shop/risky/." .
git add -A
git commit -q -m "Add Stripe checkout, webhook and success page"

git checkout -q main
git checkout -q -b feature/safe-checkout
cp -R "$HERE/shop/safe/." .
git add -A
git commit -q -m "Add Stripe checkout, webhook and success page (hardened)"

git checkout -q main

if [ -n "$REMOTE" ]; then
  git remote add origin "$REMOTE"
  git push -u origin main feature/quick-checkout feature/safe-checkout
fi

echo "Demo repo ready in $TARGET"
echo "Open two pull requests into main: feature/quick-checkout and feature/safe-checkout."
