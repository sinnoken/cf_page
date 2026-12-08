#!/usr/bin/env bash
# Cloudflare Pages build: subset (抽字) the homepage fonts to the characters index.html uses.
# Set the project's build command to:  bash tools/build.sh   (build output directory: leave empty)
# The committed fonts/ stay as they are if you run without this build; it only refreshes them.
set -euo pipefail
npm install --prefix /tmp/fonts --no-audit --no-fund --silent \
  @fontsource/noto-serif-tc@5 @fontsource/lxgw-wenkai-tc@5 @fontsource/big-shoulders-display@5
python3 -m pip install --quiet fonttools brotli
python3 tools/subset_fonts.py /tmp/fonts/node_modules/@fontsource
