# Review of the original project (brenpoly/be-more-agent)

The original code is kept, unmodified, in [`legacy/`](../legacy) for reference while
porting. It was read, not executed. It is **not** imported by the new code.

## License

- Code: **MIT**, © 2026 brenpoly (`legacy/LICENSE`). Reuse and adaptation are allowed
  as long as the copyright notice and license are kept with substantial portions.
- **Assets need more care.** The face PNGs depict BMO, a Cartoon Network character, and the
  optional "custom BMO voice" (downloaded from the original's releases) is a voice model
  of that character. The MIT license can't grant rights the author doesn't hold. Fine
  for a personal build; don't redistribute them or use them commercially.

## What it does

`agent.py` is a single file of about 1,100 lines: a Tkinter full-screen GUI with a state
machine (`warmup → idle → listening → thinking → speaking`, plus `error` and `capturing`).
The pipeline is: wake word (openWakeWord) or push-to-talk → record (sounddevice) →
whisper.cpp (subprocess) → Ollama (local LLM, streamed) → Piper TTS (subprocess) → speakers.
Tool calls are JSON in the model's text (`get_time`, `search_web` via DuckDuckGo,
`capture_image` via `rpicam-still` + moondream).

## Dependencies

| Dependency                     | Verdict for this project                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------- |
| `sounddevice` (PortAudio)      | **Keep** for audio I/O on the Pi.                                                       |
| `numpy`                        | Keep (audio buffers).                                                                   |
| `scipy`                        | **Drop.** It's heavy and only used for resampling. Use a lighter method.                |
| `openwakeword` + `onnxruntime` | **Candidate** for offline wake word. Measure RAM on the 2 GB Pi first.                  |
| `ollama`                       | **Drop.** It can't run a useful local LLM in 2 GB. Use external APIs.                   |
| `duckduckgo-search`            | Drop (fragile scraping; package since renamed). Use a provider's search tool if needed. |
| `Pillow`, `tkinter`            | Drop. The UI is now web-based.                                                          |
| whisper.cpp, Piper (binaries)  | **Optional offline fallbacks** (Piper is light; whisper `base.en` is slow on a Pi 4).   |

## Worth adapting (when the voice/agent work starts)

- **State vocabulary** (`idle / listening / thinking / speaking / error`). Map it to device
  state and expressions.
- **Sentence-chunked TTS**: queue each sentence as the LLM streams so speech starts early.
  This is the biggest perceived-latency win.
- **Interrupt handling**: one flag that stops the LLM stream, clears the TTS queue and
  kills playback (bound to a button here).
- **Audio device robustness**: `choose_input_samplerate()` probes supported rates;
  nearest-neighbour downsampling to 16 kHz avoids CPU overruns on the Pi; `sd.stop()`
  before opening a new stream avoids device contention.
- **Skip wake-word inference on silence** (`max amplitude > 200`) to save CPU.
- **Sound categories** (`greeting / ack / thinking / error` folders, pick one at random). This
  is a nice, data-driven pattern for predefined offline interactions.
- **Short memory window** (last 10 messages) and a "forget everything" voice command.
- The `.desktop` launcher idea, for kiosk start-up.

## Not carried over

- Global config loaded at import time; bare `except:` everywhere; GUI and audio logic in one class.
- JSON-in-text tool calling. Use the provider's native tool calling behind an interface.
- `memory.json` persisted by default. That conflicts with "don't store conversations by default".
- Parsing whisper.cpp stdout (fragile).
- `input.wav` written to disk on every utterance. Keep audio in memory instead.
