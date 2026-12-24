# Turning BMO off safely

**Configurações** → **Energia** → **Voltar**, **Reiniciar** or **Desligar**. Backend
`app/power/` (`adapter.py`, `coordinator.py`) and `app/api/power.py`; screen
`features/settings/power.ts`, `Settings.tsx`, `ShutdownScreen.tsx`.

## Confirmation

"BMO está ficando com soninho. Você quer desligar BMO?" with **Ainda não** (selected first)
and **Boa noite, BMO**; "BMO vai guardar todas as coisas antes de dormir." Restart has its
own question. ◀ ▶ choose, A confirms, B goes back.

It takes two calls from BMO's screen: `POST /api/power/request` returns a one-time token
(30 s), shown as the dialog; `POST /api/power/confirm` with it starts the shutdown. A wrong,
expired or reused token does nothing.

**Voice** ("desliga o BMO", "reinicia o BMO") and the assistant (`open_power_menu`, which
checks the person's own words and is blocked after web results) **only open the dialog**
(`power_confirm` event). Turning off always takes a button press. Nothing from the internet
or the language model can confirm it.

## Shutdown steps

`app_mode` becomes `shutdown` first (the coordinator's own `block` step): no new game,
gallery, music mode or settings, and the screen drops the microphone, wake word and
push-to-talk and shows BMO dozing off. Then, each with a timeout:

| Step        | Does                                                             | Timeout | Critical |
| ----------- | ---------------------------------------------------------------- | ------- | -------- |
| `screen`    | a moment for the screen to stop its microphone and sounds        | 3 s     | no       |
| `assistant` | stops any answer, speech or tool in progress                     | 5 s     | no       |
| `camera`    | cancels a pending capture                                        | 2 s     | no       |
| `shares`    | revokes photo share links                                        | 1 s     | no       |
| `pairing`   | cancels a Spotify pairing (closes its local listener)            | 3 s     | no       |
| `music`     | pauses BMO's **own** receiver if it plays (other devices: never) | 4 s     | no       |
| `flush`     | `sync`: everything on the card (saves are already fsynced)       | 15 s    | yes      |
| power       | `systemctl poweroff` / `reboot`, retried once                    | 15 s    | —        |

A failing optional step is reported and skipped. A failing critical step or power command
aborts: `app_mode` goes back to normal and BMO says "BMO não conseguiu desligar. Ele continua
acordado." Then systemd stops the services (GPIO, alarms, local models are released by the
backend's normal stop).

- The RPG cannot be open (the settings never show over a game), and its saves are written
  atomically with fsync on every save, so there is nothing to ask the game for.
- Alarms are stored in the database and come back after boot.
- **Nothing is deleted**: no Spotify tokens, no accounts, no saved networks, no photos.

The screen then says "BMO está desligando. Aguarde antes de desconectar a energia." Wait for
the green activity LED of the Pi to stop blinking before unplugging.

## Privileges

- The backend runs as BMO's user, never root. `systemctl poweroff` goes to systemd-logind,
  which asks polkit: `deploy/pi/50-bmo.rules` allows exactly `login1.power-off` and
  `login1.reboot` (and their multiple-sessions variants) to that user. No sudo.
- `/api/power/*` is `screen_only` (loopback, `X-BMO-Local`, no foreign `Origin`): not
  reachable from the network or another web page, and the LAN guard only ever opens photo
  sharing.
- Only **device mode** can power off. Anywhere else (`BMO_DEVICE_MODE=browser`, or
  `BMO_POWER_ADAPTER=simulated`) the adapter is simulated: the dialog and steps run, the
  computer stays on, and BMO wakes up after a few seconds.
- `make diag` / `GET /api/device/diagnostics` shows whether logind allows it (`Desligar pela
tela`).
