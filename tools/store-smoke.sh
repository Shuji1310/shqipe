#!/bin/sh
# Opens the store version on an emulator: does it start, show the app, and stay alive? (.github/workflows/store.yml)
P=io.github.shuji1310.shqipe
mkdir -p shots
adb shell settings put global hide_error_dialogs 1
adb install -r "$1" || exit 1
adb shell am start -W -n $P/$P.MainActivity
sleep 15
adb exec-out screencap -p > shots/1-start.png
# the web view only starts sharing its text after the first question, so ask a few times
for i in 1 2 3 4 5 6; do
  adb shell uiautomator dump /sdcard/u.xml > /dev/null; adb shell cat /sdcard/u.xml > shots/start.xml
  grep -q 'Start the trip' shots/start.xml && break
  sleep 3
done
adb shell am force-stop $P; adb shell am start -W -n $P/$P.MainActivity; sleep 10
adb exec-out screencap -p > shots/2-again.png
adb shell dumpsys package $P | grep -E 'versionName|versionCode|targetSdk'
bad=0
grep -q 'Start the trip' shots/start.xml && echo 'ok    the app shows its screen' || { echo 'FAIL  no app text on screen'; bad=1; }
[ -n "$(adb shell pidof $P)" ] && echo 'ok    still running' || { echo 'FAIL  not running'; bad=1; }
adb logcat -d -b crash | grep "$P" && { echo 'FAIL  crash'; bad=1; } || echo 'ok    no crash'
adb shell dumpsys package $P | grep -q DEBUGGABLE && { echo 'FAIL  debuggable'; bad=1; } || echo 'ok    not a debug build'
exit $bad
