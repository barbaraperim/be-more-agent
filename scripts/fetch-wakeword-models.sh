#!/usr/bin/env bash
# Downloads the openWakeWord models the screen uses for "Hey BMO" (docs/assistant.md §4g)
# into frontend/public/models/wakeword/ (not in git).
#
#   melspectrogram.onnx, embedding_model.onnx  shared feature models (Apache-2.0)
#   hey_bimo.onnx                              "Hey BMO", from brenpoly/be-more-agent (MIT),
#                                              the project this one was forked from
#   hey_jarvis_v0.1.onnx                       fallback if hey_bimo.onnx is missing
#                                              (CC BY-NC-SA 4.0: personal use only)
#   silero_vad.onnx                            Silero VAD v4 (MIT): when the person stops
#                                              talking, and noise is not sent as speech
#
# A "Hey BMO" model of your own (docs/wakeword-training.md) can replace hey_bimo.onnx: this
# script keeps a hey_bimo.onnx it does not recognise instead of downloading over it.
set -euo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)/frontend/public/models/wakeword"
BASE="https://github.com/dscripka/openWakeWord/releases/download/v0.5.1"
# Pinned to a commit so the checksum stays valid.
HEY_BMO_URL="https://raw.githubusercontent.com/brenpoly/be-more-agent/f357844871174354af17749d7d027923e7941a77/wakeword.onnx"
mkdir -p "$DIR"

fetch() {
  local file="$1" sha="$2" url="${3:-$BASE/$1}"
  if [ -f "$DIR/$file" ] && echo "$sha  $DIR/$file" | sha256sum -c --status; then
    echo "ok       $file"
    return
  fi
  curl -fsSL -o "$DIR/$file.part" "$url"
  echo "$sha  $DIR/$file.part" | sha256sum -c --status || {
    echo "checksum mismatch: $file" >&2
    rm -f "$DIR/$file.part"
    exit 1
  }
  mv "$DIR/$file.part" "$DIR/$file"
  echo "fetched  $file"
}

fetch melspectrogram.onnx ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f
fetch embedding_model.onnx 70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f
fetch hey_jarvis_v0.1.onnx 94a13cfe60075b132f6a472e7e462e8123ee70861bc3fb58434a73712ee0d2cb
fetch silero_vad.onnx a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28

HEY_BMO_SHA=2b359120c5facbc7cfe58e87812cb7c303b697f3360cb99d3cd6f9a5e1dd64b9
if [ -f "$DIR/hey_bimo.onnx" ] && ! echo "$HEY_BMO_SHA  $DIR/hey_bimo.onnx" | sha256sum -c --status; then
  echo "kept     hey_bimo.onnx (your own model)"
else
  fetch hey_bimo.onnx "$HEY_BMO_SHA" "$HEY_BMO_URL"
fi
