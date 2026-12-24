#!/usr/bin/env bash
# What the GitHub build does once its Android emulator is up.
#   LORO_SHOTS=1  pictures of every screen with sample data (shots.sh)
#   LORO_WALK=1   a signed-in walk through the real server with the test account (walk.py)
# Usage: emulator.sh <debug apk> <output folder> [signed release apk]
APK="$1"; OUT="$2"; REL="${3:-}"
mkdir -p "$OUT"
STATUS=0
if [ "${LORO_SHOTS:-1}" = "1" ]; then
  bash "$(dirname "$0")/shots.sh" "$APK" "$OUT" "$REL" || STATUS=1
fi
if [ "${LORO_WALK:-0}" = "1" ]; then
  python3 "$(dirname "$0")/walk.py" "$APK" "$OUT/walk"
  W=$?
  # 2 = signed in but a step was missed: reported, and the run is marked failed so it is looked at.
  [ $W = 0 ] || { echo "::error::The signed-in walk-through did not finish cleanly (see walk/walk.log in the pictures)"; STATUS=1; }
fi
exit $STATUS
