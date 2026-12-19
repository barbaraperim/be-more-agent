# Training the "Hey BMO" wake word

The screen listens for the wake word with [openWakeWord](https://github.com/dscripka/openWakeWord)
models running in the browser ([assistant.md §4g](assistant.md#4g-wake-word-m5-hey-bmo)).
openWakeWord ships no model for "BMO", so the screen uses **Hey Jarvis** as a stand-in until
`hey_bimo.onnx` exists. This page explains how to train that model. Training needs a GPU, so it
runs on Google Colab (free tier, about an hour), not on the Pi or the development machine.

## 1. Check the pronunciation first

openWakeWord trains only on **synthetic** speech: thousands of clips of the phrase spoken by
English Piper voices, mixed with noise and room echo. The phrase must therefore be spelled
so that an _English_ voice says it the way people say it to BMO ("Bimo", see
`features/voice/pronounce.ts`):

| Spelling      | Should sound like | Use                                                 |
| ------------- | ----------------- | --------------------------------------------------- |
| `hey beemo`   | "hei BII-mou"     | **try first**: closest to "Hey, Bimo" in Portuguese |
| `hey bee moh` | "hei bii MOU"     | alternative if the stress ends up wrong             |
| `hey bmo`     | "hei bi-em-ou"    | no: an English voice spells the letters             |
| `ei bimo`     | unpredictable     | no: English voices do not read Portuguese           |

To hear it before training (`/tmp` is fine; the voice is about 60 MB):

```sh
curl -L -o /tmp/en_US-lessac-medium.onnx \
  https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/lessac/medium/en_US-lessac-medium.onnx
curl -L -o /tmp/en_US-lessac-medium.onnx.json \
  https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json
echo 'hey beemo' | piper --model /tmp/en_US-lessac-medium.onnx --output_file /tmp/hey.wav && aplay /tmp/hey.wav
```

## 2. Train on Colab

1. Open openWakeWord's training notebook in Colab: `notebooks/automatic_model_training.ipynb`
   in the openWakeWord repository (the README links it as "Google Colab").
2. **Runtime → Change runtime type → GPU** (T4 is enough).
3. In the form at the top, set the target word/phrase to **`hey beemo`** (the spelling from §1).
   Keep the default number of examples and steps for the first try. A bigger
   false-activation penalty means fewer false wake-ups but needs a clearer "Hey BMO".
4. **Runtime → Run all.** The notebook generates the clips, downloads the noise and
   negative datasets, trains, and exports an `.onnx` (and a `.tflite`, which BMO does not
   use). The first run takes 45–90 minutes, mostly downloads and clip generation.
5. Download the `.onnx` (for example `hey_beemo.onnx`) from the Colab file browser.

The notebook evolves upstream; if a form field has a different name, the one to change is
always the target phrase.

## 3. Install it

```sh
make wakeword                                   # the shared models (once)
cp ~/Downloads/hey_beemo.onnx frontend/public/models/wakeword/hey_bimo.onnx
```

The screen picks `hey_bimo.onnx` over Hey Jarvis on its own. Reload the page; the dashboard's
_Voz → Palavra de ativação_ then shows **modelo: Hey BMO** and the indicator on BMO's face
reads “Hey BMO”. The folder is not in git (models are downloaded, not committed). For the
device, copy the file to the same folder before `make build`: the build includes it.

## 4. Tune and verify

- **Threshold.** _Voz → Palavra de ativação_ shows the live score and the session's
  maximum. Say "Hey BMO" a few times from where BMO will sit, then talk normally for a while
  (and play some music or TV). Put the threshold between the two: the scores while talking
  normally must stay well below it. 0.5 is openWakeWord's default.
- **Real voices.** Record the people who will use BMO (16 kHz, mono, 16-bit) and run the
  model test:

  ```sh
  arecord -f S16_LE -r 16000 -c 1 -d 5 /tmp/hey.wav   # say "Hey BMO" once or twice
  cd frontend
  BMO_WAKE_TEST_WAV=/tmp/hey.wav BMO_WAKE_TEST_MODEL=hey_bimo.onnx \
    npx vitest run src/features/voice/wakeword
  ```

  It prints one score per 80 ms and passes when the peak is above 0.5.

- **Not good enough?** Train again with more examples and steps, or try the alternative
  spelling. openWakeWord also documents a "custom verifier" (a small second model trained on
  real recordings of the people who use it); BMO does not run one yet.

## License note

openWakeWord's code is Apache-2.0. Its pretrained wake word models (Hey Jarvis) are
CC BY-NC-SA 4.0, and a model you train inherits whatever the downloaded training datasets
allow (some are non-commercial). For a personal BMO that is fine; check before selling one.
