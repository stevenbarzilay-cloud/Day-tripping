#!/bin/bash
# Builds dist/vendor/claude-sdk.js: the official Anthropic TypeScript SDK as one plain script for this buildless app.
# The page loads it only when someone uses their own Claude key (a recipe in Hebrew, a drawing of a dish).
# Usage: tools/build-claude-sdk.sh [sdk-version]   (needs node and npm; nothing is added to the repository but the bundle)
set -euo pipefail
VERSION="${1:-1.17.0}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cd "$WORK"
npm init -y >/dev/null
npm install --no-audit --no-fund --silent "@anthropic-ai/sdk@$VERSION" esbuild@0.28.2
cat > entry.mjs <<JS
import Anthropic from '@anthropic-ai/sdk';
window.DaytrippingClaude = {Anthropic, version: '$VERSION'};
JS
mkdir -p "$ROOT/dist/vendor"
{
  printf '/*! @anthropic-ai/sdk %s, bundled for Daytripping by tools/build-claude-sdk.sh.\n' "$VERSION"
  printf ' * Copyright Anthropic, PBC. Licensed under the Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0);\n'
  printf ' * Earlier contributions remain under the MIT license. Full texts: claude-sdk.LICENSE.txt. Source: https://github.com/anthropics/anthropic-sdk-typescript */\n'
  npx esbuild entry.mjs --bundle --format=iife --minify --target=es2020 --legal-comments=none --log-level=warning
} > "$ROOT/dist/vendor/claude-sdk.js"
cat node_modules/@anthropic-ai/sdk/LICENSE <(printf '\n\n') node_modules/@anthropic-ai/sdk/LICENSE-MIT > "$ROOT/dist/vendor/claude-sdk.LICENSE.txt"
ls -l "$ROOT/dist/vendor"
