# Training the "Hey BMO" wake word

The screen listens for the wake word with [openWakeWord](https://github.com/dscripka/openWakeWord)
models running in the browser ([assistant.md §4g](assistant.md#4g-wake-word-m5-hey-bmo)).
`make wakeword` already downloads a "Hey BMO" model: `wakeword.onnx` from
[brenpoly/be-more-agent](https://github.com/brenpoly/be-more-agent) (MIT), the project this one
was forked from, saved as `hey_bimo.onnx`. It woke for us in a live test (2026-12-28); no
validation on the Pi is recorded yet. With synthetic voices it reacted to "Hey Bimo" but not to
every variant, so if it misses real people too often, lower the threshold first (on BMO:
Configurações → Hey BMO → Sensibilidade, Alta = 0.3; in development, the dashboard), then train
your own model as below.
Training needs a GPU, so it runs on Google Colab (free tier, about an hour), not on the Pi or
the development machine. Your own `hey_bimo.onnx` replaces the downloaded one; `make wakeword`
keeps it.

> **Colab in late 2026 (Python 3.13).** The training notebook pins packages that no longer
> install there. What it needed: `pip install piper-phonemize-fix` instead of
> `piper-phonemize`; `piper-sample-generator` checked out at `213d4d5` (newer versions moved
> `generate_samples.py`); no `torch==2.5.0`/`torchvision==0.20.0` pins (use Colab's torch, with
> `TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1`); `datasets==2.14.6` with `pyarrow<21`; `git-lfs` (from
> apt); and patches for the new torchaudio (`info`/`load` removed), scipy (`sph_harm`
> removed), CMUdict ("beemo" is missing and DeepPhonemizer's download is gone) and the ONNX
> export (torch ≥ 2.9 writes a separate `.onnx.data` file unless `external_data=False`).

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
device, copy the file to the same folder in the Pi's checkout and run `scripts/pi/bmo.sh update`:
it rebuilds the screen with it (the model download keeps your own `hey_bimo.onnx`).

## 4. Tune and verify

- **Threshold.** In development, _Voz → Palavra de ativação_ shows the live score and the
  session's maximum. Say "Hey BMO" a few times from where BMO will sit, then talk normally for
  a while (and play some music or TV). Put the threshold between the two: the scores while
  talking normally must stay well below it. 0.5 is openWakeWord's default. On BMO itself,
  Configurações → Hey BMO → Sensibilidade has three thresholds: Baixa 0.7, Média 0.5, Alta 0.3.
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
