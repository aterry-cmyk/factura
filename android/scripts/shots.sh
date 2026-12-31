#!/usr/bin/env bash
# Takes pictures of the main screens on the emulator GitHub starts: the debug app is opened once
# per screen with sample data (`LoroScreen`), and the screen is saved as a PNG.
# Usage: shots.sh <debug apk> <output folder> [signed release apk]
set -u
APK="$1"
OUT="$2"
PKG=com.loroai.app
mkdir -p "$OUT"

adb install -r "$APK" || { echo "::error::The app could not be installed on the emulator"; exit 1; }
# The app asks for these on a real phone; here they are given ahead so no system dialog covers a picture.
adb shell pm grant $PKG android.permission.RECORD_AUDIO || true
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS || true
adb shell settings put system screen_off_timeout 1800000 || true
# The emulator's own home screen sometimes stalls and says so in a dialog over the app: keep those away.
adb shell settings put global hide_error_dialogs 1 || true
adb shell input keyevent KEYCODE_WAKEUP || true
adb shell wm dismiss-keyguard || true

SCREENS="door phone code signin signup-name signup-plan signup-last setup-business setup-place setup-pay setup-voice setup-prices home main-review review review-address review-guide review-terms questions thinking prices prices-guide support paper paper-paid paper-long paper-end paper-long-end document-later document-draft send contact schedule edit documents estimates document clients chat more voice-listening voice-speaking main-voice system"

shoot() { # tag, list of screens
  local tag="$1"; shift
  local first=1
  for s in "$@"; do
    adb shell am force-stop $PKG
    adb shell am start -W -n $PKG/.MainActivity --es LoroScreen "$s" >/dev/null 2>&1
    # The first launch after installing is slow.
    if [ $first = 1 ]; then sleep 12; first=0; else sleep 4; fi
    adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
    adb exec-out screencap -p > "$OUT/$tag--$s.png"
    # A crash shows as the launcher, not the app: note it so the run can fail loudly.
    if ! adb shell pidof $PKG >/dev/null; then echo "$tag--$s" >> "$OUT/CRASHED.txt"; fi
  done
}

# A current phone (as the emulator starts), light and dark.
shoot phone $SCREENS
# The phone's own dark mode.
adb shell cmd uimode night yes
shoot dark door home review document paper more voice-speaking system
adb shell cmd uimode night no

# A small phone: 320 x 568 dp, the smallest the design promises.
adb shell wm size 640x1136
adb shell wm density 320
shoot small $SCREENS
adb shell wm size reset
adb shell wm density reset

# The signed, shrunk app (when this run built one): it must start and reach its first screen by
# asking the real server who is here. It is a different signature, so the test build goes first.
REL="${3:-}"
if [ -n "$REL" ] && [ -f "$REL" ]; then
  adb uninstall $PKG >/dev/null 2>&1 || true
  if adb install "$REL"; then
    adb shell am start -W -n $PKG/.MainActivity >/dev/null 2>&1
    sleep 20
    adb exec-out screencap -p > "$OUT/release--start.png"
    if ! adb shell pidof $PKG >/dev/null; then echo "release--start" >> "$OUT/CRASHED.txt"; fi
  else
    echo "release--install" >> "$OUT/CRASHED.txt"
  fi
fi

adb logcat -d -s AndroidRuntime:E > "$OUT/crashes.log" 2>/dev/null || true
ls "$OUT" | wc -l
if [ -f "$OUT/CRASHED.txt" ]; then
  echo "::error::Some screens crashed: $(tr '\n' ' ' < "$OUT/CRASHED.txt")"
  exit 1
fi
