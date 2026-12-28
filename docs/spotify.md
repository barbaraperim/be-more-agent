# Música: BMO + Spotify

BMO toca música do Spotify por voz ("BMO, toca Os Mutantes", "pausa a música", "próxima").
A música sai da própria tela do BMO: a página roda o player oficial do Spotify (Web Playback
SDK) e aparece na conta como o aparelho Spotify Connect **BMO**. O backend busca e manda
tocar pela Web API.

```mermaid
flowchart LR
  Voice["'toca X'"] --> Orch["Orquestrador<br/>(comando local ou modelo)"]
  Orch --> Tool["play_music"]
  Tool -->|"Web API (OAuth PKCE)"| Spotify["Spotify"]
  Spotify --> Device["Aparelho Connect<br/>(o player 'BMO' na tela,<br/>ou o app no celular/PC)"]
```

- **Precisa de Spotify Premium**: é regra do Spotify para tocar e controlar a reprodução.
- Os tokens ficam no backend, em `data/assistant/spotify.json` (permissão 600), nunca no
  repositório. É PKCE, então não existe client secret. Só o token de acesso (vale 1 hora) vai
  para a tela desta máquina, porque o player do Spotify precisa dele (§2). O token de
  renovação nunca sai do backend.
- Qual aparelho toca: primeiro o player da tela, se estiver pronto; senão um aparelho
  chamado `SPOTIFY_DEVICE_NAME` (padrão `BMO`); senão o aparelho que já está tocando; senão
  o único aparelho que existir.

## 1. Criar o app no Spotify (uma vez)

1. Entre em <https://developer.spotify.com/dashboard> com a conta Premium e crie um app.
   Ele entra no tier **Personal**: o dono mais até 5 usuários.
2. Em **Redirect URIs**, cadastre exatamente `http://127.0.0.1:8000/api/spotify/callback`.
   O Spotify não aceita `localhost`; precisa ser `127.0.0.1` com porta.
3. Marque **Web API** e copie o **Client ID** para o `.env`:

   ```sh
   SPOTIFY_CLIENT_ID=...
   ```

4. Reinicie o backend. No painel (só no `make dev`), a seção **Música (Spotify)** mostra
   **Conectar Spotify**. Abra no **mesmo computador** do backend: o Spotify volta para
   `127.0.0.1`. No Pi não há painel: conecte pelo QR code (§1b) ou por um túnel
   (`ssh -L 8000:127.0.0.1:8000 pi`, depois abra `http://127.0.0.1:8000/api/spotify/login`
   no navegador do PC).

## 1b. Conectar pelo celular (QR code)

É o jeito de quem ganhou o BMO conectar a **própria** conta, sem teclado. Basta dizer "BMO,
conecta o Spotify" (ou "troca a conta do Spotify"), ou usar o botão no painel (no `make dev`).
A tela mostra um QR code:

1. O celular, **no mesmo Wi-Fi**, escaneia e abre o login do Spotify. A tela de autorização
   sempre aparece (`show_dialog`), então dá para trocar de conta.
2. O Spotify volta para a página estática
   `https://barbaraperim.github.io/be-more-agent/spotify-callback.html`
   ([`frontend/public/spotify-callback.html`](../frontend/public/spotify-callback.html)).
3. Essa página, no próprio celular, manda o código para o BMO na rede local
   (`http://<ip-do-BMO>:8765/spotify/callback`). O endereço vai dentro do `state`, e a página
   só aceita endereços de rede privada.
4. O BMO troca o código pelos tokens e a tela mostra "Spotify conectado! 🎶".

Segurança:

- A porta 8765 só fica aberta na rede local **enquanto o QR está na tela**, por no máximo
  10 min. Ela só responde a esse único caminho, com o `state` daquele QR, e fecha logo
  depois.
- O resto do backend continua fechado para a rede: em `127.0.0.1` ou, numa instalação nova
  no Pi, em `0.0.0.0` com `BMO_LAN_ACCESS=share_only` (da rede, só as páginas de
  compartilhar fotos).
- O código sozinho não serve para nada: o verificador PKCE nunca sai do BMO.

Configuração:

- `SPOTIFY_RELAY_URI=https://barbaraperim.github.io/be-more-agent/spotify-callback.html` no
  `.env`.
- Cadastre essa mesma URL em **Redirect URIs** no app do Spotify.
- A página só existe depois que o código chega na `main`, porque é de lá que o Pages publica.
- A conta precisa estar em **User Management** no app (até 5 pessoas além da dona) e ser
  Premium.
- `SPOTIFY_PAIR_PORT` muda a porta (padrão 8765). `SPOTIFY_PAIR_HOST` fixa o IP se a detecção
  automática errar.

Revogou o acesso? Na próxima chamada o backend apaga os tokens: no BMO, o modo música passa a
pedir a conexão (A mostra o QR code); no `make dev`, o painel volta a mostrar "Conectar".

## 2. O alto-falante do BMO: o player na tela

`frontend/src/features/music/webPlayer.ts` carrega o
[Web Playback SDK](https://developer.spotify.com/documentation/web-playback-sdk) do Spotify
na própria página do BMO. A página vira um aparelho Spotify Connect chamado `BMO`
(`SPOTIFY_DEVICE_NAME`), e o som sai pela mesma saída da voz do BMO (PipeWire no Pi).

- **Permissões**: o login pede também `streaming`, `user-read-email` e `user-read-private`,
  que o SDK exige. Um login feito antes disso continua controlando outros aparelhos, mas não
  toca na tela: o painel (no `make dev`) avisa, e o BMO pede para conectar de novo pelo QR code
  (`music_needs_reconnect`).
- **Token**: `GET /api/spotify/player-token` (só a tela desta máquina, cabeçalho
  `X-BMO-Local`) devolve o token de acesso e quando ele expira, renovado pelo backend se
  preciso. O player pede de novo um minuto antes de expirar.
- **Relatos**: o player avisa o backend (`POST /api/music/receiver`) quando fica pronto ou
  some, a cada mudança de faixa ou pausa, e a cada 15 s. O backend usa isso no modo música
  (sem chamar a Web API) e para escolher o aparelho do `play_music`. Sem relato por 45 s, o
  backend esquece o player (página recarregada ou fechada).
- **Começo**: o player só carrega o SDK quando o Spotify está conectado com essas
  permissões. Até lá, pergunta de novo a cada minuto; depois do QR code, começa na hora.
- **Outro login**: depois de um QR code novo (talvez de outra conta), o player da tela sai e
  começa de novo com o login novo, para nunca continuar tocando na conta de antes. Com o
  Spotify desconectado (`POST /api/spotify/disconnect`), o player sai em até 15 s (ele
  confere `GET /api/spotify/status`, local, a cada relato) e espera um login novo. Conectar de
  novo a mesma conta também reinicia o player (a música que tocava no BMO para). Trocar de
  conta pelo login do painel no navegador, sem QR, não é percebido: `bmo.sh kiosk restart`.
  Testado só com testes automatizados (28/12/2026); no Pi, com contas reais, ainda não.
- **Widevine**: o Spotify protege o áudio com DRM, então o Chromium precisa do Widevine. No
  Pi, o Chromium do Raspberry Pi baixa sozinho, alguns minutos depois de abrir com internet
  (no perfil `~/.config/bmo-kiosk`, em `WidevineCdm/`). Testado em 28/12/2026 num Pi 5
  (kernel de páginas de 16K) com o Widevine 4.10.3112.0 baixado assim. O pacote
  `libwidevinecdm0` em `/opt/WidevineCdm` não é usado por um perfil novo. Sem Widevine, o
  SDK falha ao iniciar (`initialization_error`) e o player tenta de novo depois (1 min,
  2 min… até 10 min).
- **Autoplay**: no kiosk, a política do Chromium que o `install.sh --admin` instala
  (`AutoplayAllowlist`, `deploy/pi/chromium-policy.json`) libera o som da página do BMO; sem
  ela, o kiosk abre com `--autoplay-policy=no-user-gesture-required`. Então a música começa
  por voz, sem toque na tela. Num Chromium comum (`make dev`), basta ter clicado na página
  uma vez.
- **Offline**: o SDK vem do CDN do Spotify. Sem internet ele não carrega e o player tenta de
  novo mais tarde; o resto do BMO não depende dele.
- **Duas telas abertas** (o Pi e o navegador do PC, por exemplo) são dois aparelhos `BMO` na
  conta. O backend usa o último que se apresentou.

**Diagnóstico**: `make diag` mostra "Spotify na tela": se o Widevine do kiosk já foi baixado
e se o player da tela está pronto (nunca a conta).

**Por que não go-librespot**: até dezembro de 2026 o BMO usava o
[go-librespot](https://github.com/devgianlu/go-librespot) como alto-falante. O pareamento
funcionava, mas o Spotify recusava a chave de áudio de toda faixa
(`failed retrieving aes key with code 1`) e o receptor pulava as músicas. Segundo o autor do
go-librespot (issue #279), o Spotify está desativando esse tipo de aparelho (eSDK legado) e
não habilita contas novas. O `install.sh` remove o receptor antigo, inclusive as credenciais
que ele guardava em `~/.config/go-librespot`.

## 2b. Pareamento pelo QR code: ciclo de vida

`SpotifyPairing` (`app/assistant/spotify_pairing.py`): uma sessão por vez, cada uma com um
número de geração. Pedir de novo fecha a anterior. O servidor local fecha em todos os
caminhos (sucesso, erro, expirado, cancelado, falha ao abrir, troca de rede, desligamento).
Um callback repetido responde 409 e não troca o código duas vezes; um callback de uma sessão
antiga é recusado (`superseded`). PKCE e `state` continuam obrigatórios. Tokens nunca vão
para os logs; para a tela, só o token de acesso do player (§2). Uma tela que se reconecta
descarta o QR code que mostrava (um backend que reiniciou nunca o cancela); se ele ainda
vale, o backend o manda de novo na mesma conexão.

## 3. O que o BMO entende

| Pedido                                           | Quem resolve                    | Ferramenta            |
| ------------------------------------------------ | ------------------------------- | --------------------- |
| "toca Os Mutantes", "toca a música Baby"         | comando local (sem modelo)      | `play_music` (track)  |
| "toca algo do Caetano"                           | comando local                   | `play_music` (artist) |
| "toca a playlist de estudo", "toca o álbum X"    | comando local                   | `play_music`          |
| "pausa a música", "continua a música", "próxima" | comando local                   | pause/resume/next     |
| "que música é essa?"                             | comando local                   | `get_now_playing`     |
| "conecta o Spotify", "troca a conta do Spotify"  | comando local                   | `connect_spotify`     |
| "toca a nossa música", "algo calmo", "mais alto" | modelo (com memória e contexto) | qualquer uma          |

- `play_music` só roda se a mensagem pediu música (verificado no código, como na memória).
  Ela procura e confere o aparelho **antes** de responder. Assim BMO só anuncia o que
  realmente vai tocar, e a música começa **depois** que ele termina de falar. Se a resposta
  for interrompida, nada toca.
- Falhas viram falas honestas: sem aparelho ligado, não achou, sem Premium, Spotify fora.
- A busca do tier Personal devolve no máximo 10 resultados; BMO pede 5 e toca o primeiro.

## Modo música

Tela "tocando agora" com o BMO dançando: [music-mode.md](music-mode.md).

## Próximos passos

- Playlists da própria conta ("minha playlist X"): precisa do escopo `playlist-read-private`.
