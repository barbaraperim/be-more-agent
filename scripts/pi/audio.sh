#!/usr/bin/env bash
# Make the USB sound adapter BMO's speaker and microphone (PipeWire, Raspberry Pi OS
# desktop). Run ON the Pi as the desktop user, with the adapter plugged in:
#
#   ./scripts/pi/audio.sh            # pick the USB device, set volumes, play a test tone
#   ./scripts/pi/audio.sh --list     # only show what is there
#
# Chromium (the kiosk) uses PipeWire's defaults, so this is all the screen needs. WirePlumber
# remembers the choice across reboots.
set -euo pipefail

if ! command -v wpctl >/dev/null; then
  echo "wpctl not found: this needs PipeWire (Raspberry Pi OS desktop has it)." >&2
  echo "ALSA cards:"; aplay -l 2>/dev/null || true
  exit 1
fi

echo "== Cards (ALSA)"
aplay -l 2>/dev/null | grep '^card' || echo "  (no playback cards)"
arecord -l 2>/dev/null | grep '^card' || echo "  (no capture cards)"
echo
wpctl status | sed -n '/Audio/,/Video/p' | sed '/Video/d'
[[ "${1:-}" == "--list" ]] && exit 0

# "│  *   52. USB Audio Device Analog Stereo [vol: 0.40]" -> 52
usb_id() {
  wpctl status | sed -n "/$1:/,/^ *├─ [A-Z]/p" | grep -i 'usb' | head -1 |
    sed -E 's/[^0-9]*([0-9]+)\..*/\1/'
}
SINK="$(usb_id Sinks || true)"
SOURCE="$(usb_id Sources || true)"

if [[ -z "$SINK" && -z "$SOURCE" ]]; then
  echo "No USB audio device found. Plug the adapter in and run this again." >&2
  exit 1
fi
if [[ -n "$SINK" ]]; then
  wpctl set-default "$SINK"
  wpctl set-volume "$SINK" 0.8
  wpctl set-mute "$SINK" 0
  echo "Speaker: node $SINK (volume 80%)"
else
  echo "!! no USB speaker output found" >&2
fi
if [[ -n "$SOURCE" ]]; then
  wpctl set-default "$SOURCE"
  wpctl set-volume "$SOURCE" 0.9
  wpctl set-mute "$SOURCE" 0
  echo "Microphone: node $SOURCE (gain 90%)"
else
  echo "!! no USB microphone found" >&2
fi

if [[ -n "$SINK" ]] && command -v speaker-test >/dev/null; then
  echo "== Test tone (2 s)"
  timeout 3 speaker-test -t sine -f 660 -l 1 -p 2 >/dev/null 2>&1 || true
fi
if [[ -n "$SOURCE" ]] && command -v pw-record >/dev/null && command -v pw-play >/dev/null; then
  echo "== Say something for 3 seconds..."
  TMP="$(mktemp --suffix .wav)"
  timeout 3 pw-record "$TMP" || true
  echo "== Playing it back"
  pw-play "$TMP" || true
  rm -f "$TMP"
fi
