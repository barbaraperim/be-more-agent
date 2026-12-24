# Personal media

The owner's own photos, recordings and beatmaps. They are version-controlled and published
with the game, by the owner's choice. **`music/` is the exception**: commercial recordings
stay local (git-ignored), so they are never in the repository or on the public site.
The game loads these files at runtime and works without any of them (it shows a placeholder,
or "sem gravação").

| File                                                            | Used by                                                                                                                                                                                       |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `memories/mirror-photo.jpg`                                     | The circular mirror in Luís's apartment (`luis_mirror`). Any square-ish photo; it is shown inside a round frame.                                                                              |
| `memories/all-gummed-up-inside.mp3`                             | Luís cantando "All Gummed Up Inside" (a gravação real). Toca no violão da sala (`luis_guitar`, que revela a memória) e em "Cantar no chuveiro" (`luis_shower`).                               |
| `memories/klimt-fan.jpg`                                        | The Klimt fan in Babi's apartment (`babi_klimt_fan`) → memory "O Beijo".                                                                                                                      |
| `memories/cabaret-vinyl.jpg`                                    | The Cabaret record cover (`babi_cabaret_vinyl`) → memory "Life is a Cabaret".                                                                                                                 |
| `memories/date-with-luis-1.jpg` … `-3.jpg`                      | The date table in the Restaurante Peruano (`peruvian_date_table`) → memory "Visão de um date com o Luís". Portrait 3:4; shown whole (never cropped), left/right switches photos.              |
| `memories/goethe-monument.jpg`                                  | Monumento a Goethe na Villa Borghese (`goethe_statue`) → memória "Aos pés de Goethe". Retrato 3:4.                                                                                            |
| `memories/villa-borghese-map.jpg`                               | Placa com o mapa na entrada da Villa Borghese (`villa_borghese_map_sign`) → memória "Pianta generale".                                                                                        |
| `memories/uba-night.jpg`                                        | Missão "Cerveja com a Babi" (pedir uma bebida numa mesa do UBA Taverna com a Babi) → memória "Uma noite no UBA".                                                                                   |
| `memories/beijo-tabaco.jpg` | A cigarreira com O Beijo (presente da Babi ao Luís) e o isqueiro de Veneza (presente do Luís a ela). Sacada do Luís (`luis_balcony`, "Fumar um cigarro") → memória "O Beijo com gosto de tabaco". |
| `memories/sirius.jpg` | Sirius deitado no chão. Abre na primeira vez que Luís brinca com ele ("Brincar", apartamento da Babi) → memória "Em memória do gordinho". Retrato 3:4; também listada no perfil dele no Catedex. |
| `memories/virgilio.jpg` | Virgílio deitadinho na cama do Luís, deixando carinho na barriga. Abre na primeira vez que Luís faz carinho nele enquanto ele descansa na cama (apartamento do Luís, depois de conquistado) → memória "Carinho na barriga". Retrato 3:4. |
| `memories/tocheco.jpg` | Tocheco na cama do Luís, debaixo dos travesseiros (o Virgílio aparece ao lado). Abre na primeira vez que Luís observa o Tocheco dormindo na cama (apartamento do Luís) → memória "Debaixo dos travesseiros". Retrato 3:4. |
| `murals/aragaios-mural.jpg`                                     | The owner's photo of the real mural by @aragaios at the 40s (`unesp_lich_mural`). "Observar desenho" shows it whole (the pixel version only stands in when the file is missing). |
| `music/maybe-this-time.mp3`                                     | "Maybe This Time" (Cabaret), an excerpt (1:15 to the end): played by Babi's record player for the Cabaret record and playable in the rhythm game once charted.                                |
| `music/lover-you-shouldve-come-over.mp3`                        | "Lover, You Should've Come Over" (Jeff Buckley), an excerpt (4:48 to the end): its own record on Babi's shelf, playable in the rhythm game once charted.                                      |
| `music/youll-be-back.mp3`                                       | "You'll Be Back" (Hamilton), an excerpt (the first 2:00): its own record on Babi's shelf.                                                                                                     |
| `music/lithium.mp3`                                             | "Lithium" (Nirvana), an excerpt (the first 2:05): its own record on Babi's shelf.                                                                                                             |
| `music/science-fiction-double-feature.mp3`                      | "Science Fiction/Double Feature" (The Rocky Horror Picture Show), an excerpt (the first 2:00): its own record on Babi's shelf.                                                                |
| `music/sorvete-de-flocos.mp3`                                   | "Não Trocaria um Sorvete de Flocos Por Você" (Soulstripper), an excerpt (0:37–2:37). Only at the ice cream cart near the UBA, when Babi is with Luís (`overworld/iceCream.ts`); not a record. |
| `music/ela-e-profissional.mp3`, `music/bolhas-makiavelicas.mp3` | Funk. Only at the UBA: the speaker ("Escolher música") and its rhythm playlist ("Dançar"). Whole songs.                                                                                       |
| `music/medo-do-escuro.mp3`                                      | "Medo do Escuro" (Falamansa), forró, the first 2:00. Only at the UBA, like the funk songs.                                                                                                    |
| `music/eu-acho-que-te-amo.mp3`                                  | "Eu Acho Que Te Amo e Que Passei dos Limites" (Baby Internet), whole song. Plays when Luís watches "Videoclipes" on his TV.                                                                   |
| `rhythm/<track>/<difficulty>.json`                              | Beatmaps for the songs above: automatic drafts (`python game-design/generator/rhythm_draft.py`), refined in the dev editor (`rhythm-editor.html`).                                            |
| `cats/sirius.jpg`, `cats/tocheco.jpg`, `cats/virgilio.jpg`                       | Optional. A photo of each cat in its Catedex profile (Siena has none: only her pixel portrait) (A switches between the photo and the pixel portrait). Without it, the pixel portrait is shown.                                          |

To replace a file, overwrite it with the same name. No code changes are needed.
See `docs/apartment.md`, `docs/babi-apartment.md`, `docs/peruvian-restaurant.md` `docs/unesp-library.md` and `docs/companions.md` for details.
