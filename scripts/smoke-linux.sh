#!/bin/sh
# Starts an installed mechdraw with a file, as a double-click would, and waits until its window is
# named after that file: the page loaded, the file was read and the drawing was made.
# Usage: smoke-linux.sh <screenshot.png> <file> <command to start mechdraw...>
# Needs xvfb, xdotool, imagemagick, openbox and dbus.
set -eu
shot=$1; file=$2; shift 2
name=$(basename "$file"); name=${name%.*}
export DISPLAY=:77 HOME="$(mktemp -d)" WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1
Xvfb :77 -screen 0 1440x940x24 >/dev/null 2>&1 & xvfb=$!
# the app runs in its own process group, so that its web processes stop with it
trap 'kill -9 -- "-$app" 2>/dev/null || true; kill $wm $xvfb 2>/dev/null || true' EXIT
app=; wm=
sleep 1
openbox >/dev/null 2>&1 & wm=$!
setsid dbus-run-session -- "$@" "$file" & app=$!
for _ in $(seq 60); do
  title=$(xdotool getactivewindow getwindowname 2>/dev/null || true)
  case $title in "$name"*mechdraw)
    sleep 3
    import -window root "$shot"
    echo "Opened: $title"
    exit 0 ;;
  esac
  sleep 1
done
import -window root "$shot"
echo "mechdraw did not open $file within 60 s" >&2
exit 1
