# Wi-Fi from BMO's screen

Choose a network, type its password and connect with BMO's own buttons, no keyboard or SSH.
Backend `app/network/` (`manager.py`: adapters, `service.py`: states and side effects) and
`app/api/network.py`. Screen: `features/settings/` (`Settings.tsx`, `model.ts`,
`keyboard.ts`, `network.ts`).

## Opening

▶ on BMO's face opens **Configurações** → **Wi-Fi**. Up/down choose, A opens or confirms,
B goes back. The Wi-Fi screen shows the current network, its signal and whether the
internet answers, then the networks around (one row per name, the strongest access point,
🔒 for a password), **Procurar redes de novo** and **Rede oculta**.

A network opens its actions: **Conectar** (asks a password only for a new secured network;
an open or saved one connects right away), **Desconectar** (the current one),
**Esquecer esta rede** (saved ones), **Voltar**.

## On-screen keyboard

D-pad moves, A presses the key, the triangle deletes, B cancels. Layers: lower case, upper case
(`ABC`/`abc`), digits and symbols (`?!@`, `#+=`) together covering all printable ASCII; space,
⌫, **mostrar/ocultar** (passwords only), **cancelar**, **OK**. Passwords show as dots by
default. The same keyboard (`KeyboardView.tsx`) types the video search
([video-mode.md](video-mode.md)), where a tap on a key presses it too. A hidden network asks its name, then its password (empty means an open network).

## States

`disconnected`, `scanning`, `connecting`, `connected`, `auth_failed`, `unavailable` (out of
reach), `no_internet` (on Wi-Fi but NetworkManager's connectivity check fails: no internet,
limited or a captive portal) and `manager_unavailable` (no NetworkManager or no permission).
Wi-Fi and internet are shown separately. A wrong password goes back to the keyboard, empty,
to try again.

- **`unknown` / `stale`**: when NetworkManager does not answer a status call (timeout, a
  passing error), the last known state comes back with `stale: true` (the screen adds "BMO
  está olhando de novo…"); with nothing known yet the phase is `unknown`. Only a missing
  NetworkManager, no permission or no Wi-Fi device is `manager_unavailable`.
- **A failed scan** (`scan_unavailable`) does not hide the connection: the status does not
  depend on the scan (the signal bars just go missing).

## Profiles

A saved network is a NetworkManager **profile**: a UUID, a NAME (anything — Raspberry Pi
Imager's `preconfigured`, `Casa 1`, a custom label) and the real SSID inside
(`802-11-wireless.ssid`). BMO reads the SSID of each profile and uses the **UUID** for every
operation; it never takes a NAME for an SSID and never addresses a profile by name.

- **Connect** to a saved network without typing a password: its most recently used profile
  (`connection up uuid …`). With a password, or a network not saved: `device wifi connect`.
- **Forget** a network: every profile whose real SSID is that network, each by UUID. A profile
  merely _named_ like it is not touched.
- **Several profiles for one SSID** are shown as one saved network.

## Security

- **The password**: lives only in the settings component's React state while it is typed
  (never the app store, local storage, logs, the assistant's history or memory, or any AI
  provider), goes in one `POST /api/network/connect`, and reaches `nmcli` on **stdin**
  (`--ask`), never on the command line (where `ps` would show it). NetworkManager stores it
  in its own connection profile (root-only files). Errors never echo it: the API parses the
  body itself because FastAPI's 422 answers include the input.
- **Commands**: `nmcli` is run with an argument list (no shell); the network name is one
  argument, validated (1–32 characters, no control characters, not starting with `-`).
- **Who may call**: `/api/network/*` is `screen_only` (loopback client, the `X-BMO-Local`
  header, no foreign `Origin`): another device on the network or another web page cannot.
- **Privileges**: the backend runs as BMO's user. `deploy/pi/50-bmo.rules` (polkit, installed
  by `scripts/pi/install.sh`) allows that user exactly NetworkManager's network control,
  Wi-Fi scan and connection settings, nothing else.
- Saved networks are **never deleted automatically**. A failed attempt — wrong password,
  timeout, cancellation, NetworkManager restarting — removes only profiles it provably
  created (a UUID that did not exist before the attempt, holding this SSID), so
  NetworkManager does not keep retrying a wrong password. If the list of profiles could not
  be read before the attempt, nothing is deleted. Then it brings the previous profile back
  (by UUID). Cleanup runs to the end even when the request is cancelled.
- **Subprocesses**: on a timeout or a cancellation, `nmcli` is killed and reaped.

## When the network changes

Noticed by any status call and by a 20 s watcher (device mode only):

- photo share links are revoked and the Spotify pairing QR code is cancelled (both print
  the old address in a QR code); a new QR can be asked for right away;
- the music player's backoff is reset so it asks Spotify again immediately;
- saves, photos and memories are files on the device: never touched.

## Development

Outside device mode (`BMO_NETWORK_ADAPTER=auto`) the adapter is simulated: networks
"Casa do BMO" (saved, connected), "Café da Esquina" (open), "Wi-Fi da Vizinha" (out of
reach) and "Biblioteca"; the password that works is `bmo12345`. `BMO_NETWORK_ADAPTER=nmcli`
forces the real one.

## Not supported

- **Enterprise networks** (WPA2/WPA3-Enterprise, 802.1X: user name + certificate).
- **Captive portals** (hotel, café login pages): shown as "no internet", BMO does not open
  them.
- Network names outside printable characters are listed but cannot be typed on the
  keyboard (ASCII only).
- Wi-Fi only: Ethernet works through NetworkManager as usual but has no screen.
