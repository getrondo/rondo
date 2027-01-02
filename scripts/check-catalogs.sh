#!/bin/sh
set -eu

# Extract in isolation so even an interrupted check leaves local translations intact.
cd apps/web-app
work=$(mktemp -d .catalog-check.XXXXXX)
trap 'rm -rf "$work"' EXIT
trap 'exit 1' INT TERM
cp -R locales lingui.config.ts package.json "$work/"
mkdir "$work/src"
cp -R src/landing "$work/src/"
(
    cd "$work"
    bun run i18n:extract
    bun run i18n:compile
)
diff -qr locales "$work/locales"
