#!/usr/bin/env bash
set -e
mkdir -p out
export DEMO_LOGIN_CODE=$(shuf -i 100000-999999 -n 1)  # one-time code for this local run only
node tools/play-video/server.mjs /tmp/key.pem /tmp/cert.pem > out/server.log 2>&1 &
trap "kill $!" EXIT
adb reverse tcp:8443 tcp:8443
adb install driver-app/build/nahagim-2.6.0-store.apk
adb shell settings put secure location_mode 3
python3 -I tools/play-video/record.py out || { adb logcat -d -t 400 > out/logcat.txt; exit 1; }
