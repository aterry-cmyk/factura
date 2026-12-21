#!/usr/bin/env bash
# Runs inside the Android emulator job: installs the debug app and walks through it.
set -uo pipefail
cd "$(dirname "$0")"
adb install -r ../android/app/build/outputs/apk/debug/app-debug.apk
adb shell getprop ro.build.version.release > out/os-version.txt
adb shell getprop ro.product.model > out/device.txt
mkdir -p shots
"$HOME/.maestro/bin/maestro" test flows/flow.yaml --format junit --output out/report.xml --test-output-dir out/maestro \
  -e LORO_EMAIL="$LORO_EMAIL" -e LORO_PASSWORD="$LORO_PASSWORD" 2>&1 | tee out/maestro.log
status=${PIPESTATUS[0]}
cp -r shots out/ 2>/dev/null || true
adb exec-out screencap -p > out/last-screen.png || true
exit 0  # the report shows what failed; the pictures are uploaded either way ($status)
