# Música: BMO + Spotify

BMO toca música do Spotify por voz ("BMO, toca Os Mutantes", "pausa a música", "próxima").
BMO não toca o áudio sozinho: ele **controla** um aparelho Spotify Connect.

```mermaid
flowchart LR
  Voice["'toca X'"] --> Orch["Orquestrador<br/>(comando local ou modelo)"]
  Orch --> Tool["play_music"]
  Tool -->|"Web API (OAuth PKCE)"| Spotify["Spotify"]
  Spotify --> Device["Aparelho Connect<br/>(go-librespot 'BMO' no Pi,<br/>ou o app no celular/PC)"]
```

- **Precisa de Spotify Premium**: é regra do Spotify para controlar a reprodução.
- Os tokens ficam só no backend, em `data/assistant/spotify.json` (permissão 600). Não vão
  para a tela nem para o repositório. É PKCE, então não existe client secret.
- Qual aparelho toca: primeiro o chamado `SPOTIFY_DEVICE_NAME` (padrão `BMO`), se estiver
  online. Senão, o aparelho que já está tocando. Senão, o único aparelho que existir. Durante
  o desenvolvimento, basta deixar o Spotify aberto no PC ou no celular.

## 1. Criar o app no Spotify (uma vez)

1. Entre em <https://developer.spotify.com/dashboard> com a conta Premium e crie um app.
   Ele entra no tier **Personal**: o dono mais até 5 usuários.
2. Em **Redirect URIs**, cadastre exatamente `http://127.0.0.1:8000/api/spotify/callback`.
   O Spotify não aceita `localhost`; precisa ser `127.0.0.1` com porta.
3. Marque **Web API** e copie o **Client ID** para o `.env`:

   ```sh
   SPOTIFY_CLIENT_ID=...
   ```

4. Reinicie o backend. No painel, a seção **Música (Spotify)** mostra **Conectar Spotify**.
   Abra no **mesmo computador** do backend: o Spotify volta para `127.0.0.1`. No Pi, faça
   pelo kiosk ou por um túnel (`ssh -L 8000:127.0.0.1:8000 pi`, depois abra o painel
   localmente).

## 1b. Conectar pelo celular (QR code)

É o jeito de quem ganhou o BMO conectar a **própria** conta, sem teclado. Basta dizer "BMO,
conecta o Spotify" (ou "troca a conta do Spotify"), ou usar o botão no painel. A tela mostra
um QR code:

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
- O resto do backend continua em `127.0.0.1`.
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

Revogou o acesso? Na próxima chamada o backend apaga os tokens e o painel volta a mostrar
"Conectar".

## 2. O alto-falante do BMO: go-librespot (Pi)

[go-librespot](https://github.com/devgianlu/go-librespot) faz o Pi aparecer no Spotify como
um aparelho chamado "BMO". Esboço da configuração (`~/.config/go-librespot/config.yml`):

```yaml
device_name: BMO
device_type: speaker
audio_backend: pulseaudio # ou alsa
zeroconf_enabled: true # aparece no app do Spotify na mesma rede
credentials:
  type: zeroconf
```

Rode como serviço `systemd --user`. A primeira conexão é pelo app do Spotify (celular na
mesma rede → aparelho "BMO"). Depois o backend encontra o BMO pelo nome.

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

## Próximos passos

- **Abaixar a música enquanto BMO fala** (foco de áudio: música 20 < fala 30). Com o
  go-librespot dá para fazer pela API local dele, sem a latência da Web API.
- Card de "tocando agora" na tela de 800 × 480 e expressão dançante.
- Playlists da própria conta ("minha playlist X"): precisa do escopo `playlist-read-private`.
- Instalar e testar o go-librespot no Pi.
