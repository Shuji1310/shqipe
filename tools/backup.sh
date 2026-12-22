#!/bin/sh
# Saves the last committed version as ../shqipe-versions/shqipe-v<version>.zip. Run BEFORE changing anything.
cd "$(dirname "$0")/.." || exit 1
v=$(git show HEAD:version.js | sed -n "s/.*SHQIPE_VERSION = '\(.*\)'.*/\1/p")
mkdir -p ../shqipe-versions
f="../shqipe-versions/shqipe-v$v.zip"
[ -e "$f" ] && { echo "already saved: $f"; exit 0; }
git archive --format=zip -o "$f" HEAD && unzip -tq "$f"
