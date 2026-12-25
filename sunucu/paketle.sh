#!/bin/sh
# Packs what the owner's computer needs into EnZenginler-Sunucu.zip (committed files only).
set -eu
cd "$(dirname "$0")/.."
git archive --format=zip --prefix=EnZenginler-Sunucu/ -o "${1:-EnZenginler-Sunucu.zip}" "${2:-HEAD}" \
  .dockerignore package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json \
  packages apps/server apps/web sunucu \
  ':(exclude)apps/web/android' ':(exclude)apps/web/ios' ':(exclude)apps/web/e2e'
