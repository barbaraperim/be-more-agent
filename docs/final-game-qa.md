# Auditoria final — Be More Affection (Release Candidate)

- **Data:** 26/12/2026
- **Base:** `main` em `728e734`, branch `barbaraperim/qa-final`.
- **Escopo:** criativo congelado. Nenhum minigame, mapa, personagem, sistema ou missão novo. Só correções objetivas de funcionamento. Mudanças criativas ficam listadas para a autora decidir (§7.2).
- `ending/finalMessage.ts` **não foi tocado**.

## 0. Resumo

|                                       |                                                                                                                                                                                                                                                                                                        |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P0 (bloqueio, crash, save corrompido) | **nenhum encontrado**                                                                                                                                                                                                                                                                                  |
| P1 encontrados                        | 7: **todos corrigidos** e cobertos por teste ou verificação no navegador                                                                                                                                                                                                                               |
| P2 encontrados                        | 36: 21 corrigidos (6 por decisão da autora: OPT-4, NAR-6, NAR-2, NAR-7, UI-5, UI-14); NAR-3 e NAR-4 mantidos como estão pela autora; SAVE-5 rebaixado a P3. Pendentes: 12 objetivos (ritmo de avisos, sobreposições visuais, robustez de backup); nenhuma decisão criativa. Nenhum bloqueia a campanha |
| P3 encontrados                        | dezenas: 13 corrigidos (OPT-5/6/7/9, NAR-13; por decisão da autora: NAR-8, NAR-9, NAR-10, NAR-14, PACE-9, PACE-12, OPT-12, CAMP-4), mais a quebra da pergunta final; PACE-10 mantido pela autora; o resto é cosmético, docs ou decisão criativa                                                        |
| Testes                                | 1181 passando, 1 pulado (antes: 1171). typecheck, eslint e prettier limpos                                                                                                                                                                                                                             |
| Veredito                              | **Apto para 1.0, condicionado** a uma sessão no aparelho de 5" e a um playthrough humano completo (§8, §10)                                                                                                                                                                                            |

### Classificação usada

- **P0**: impede terminar o jogo, crash ou perda/corrupção de save.
- **P1**: trava uma etapa da campanha, torna uma recompensa impossível, perde dados em situação plausível, ou estraga um momento central (texto cortado no caminho principal, spoiler).
- **P2**: problema real e contornável, ou que atrapalha a experiência sem impedir nada.
- **P3**: cosmético, raro, documentação desatualizada ou texto pontual.

### Como cada item foi verificado

Cada cenário traz uma destas etiquetas. Inspeção estática **não** é apresentada como jogada.

- **[Jogado]**: executado no jogo real (Chrome headless, build de dev). As ações usaram os botões do BMO pelo mapeamento de teclado (Z = A, X = B, Enter = ▲ toque/segurado, setas = D-pad).
  - Para encurtar caminhos, Luís foi às vezes **teleportado** para perto de uma porta ou objeto. A interação em si foi sempre feita com os botões.
  - Na luta do Lich, as Fases I, III e IV foram jogadas por **bots de teclado** dentro da página.
- **[Save injetado]**: o estado foi preparado com as funções reais do modelo (as mesmas que as cenas chamam) e depois jogado no navegador a partir dali.
- **[Teste]**: teste automatizado (vitest), de unidade ou de integração no nível do modelo. Não roda as cenas Phaser.
- **[Estático]**: leitura de código, mapas e textos. Seis auditorias independentes: campanha, sistemas opcionais, narrativa, ritmo de avisos, UI e saves.

---

## 1. Fluxo da campanha

| #   | Etapa                                                                              | O que libera (código)                                                                                                                            | Orientação ao jogador                         | Verificação                                                    |
| --- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- | -------------------------------------------------------------- |
| 1   | Prólogo: BMO acorda, Projeto Cartografia                                           | `cartografia_ativada`; missão `investigar_apartamento`                                                                                           | Fala do BMO, cartão do projeto                | [Jogado]                                                       |
| 2   | Primeiro fenômeno (gatos)                                                          | carinho no Tocheco/Virgílio ou sofá com gato → `fenomeno_gatos`, objetivo `ver_cartografia`; portas bloqueadas até ver a Cartografia             | "Primeiro veja a Cartografia"                 | [Jogado]                                                       |
| 3   | Ver a Cartografia                                                                  | menu do BMO (▲) → Cartografia → objetivo `explorar`                                                                                              | Missão no menu                                | [Jogado]                                                       |
| 4   | Chamado da Babi                                                                    | primeira saída para a rua → `chamado_babi`, marco `prologo`                                                                                      | Pontos-guia até a porta dela                  | [Jogado]                                                       |
| 5   | Golden Park (Cap. I)                                                               | entrar no apartamento → `visita_golden_park`, `capitulo_1`                                                                                       | Cartão do capítulo                            | [Jogado]                                                       |
| 6   | Cap. II, em qualquer ordem: disco, gato (Sirius/Siena), dança, Gi                  | atividades `listen_music` / `dance_together_*`, gato registrado, `gi_conquistada`                                                                | Missão "x/4" com o que falta                  | disco [Jogado]; restante [Teste]                               |
| 7   | Cap. III, Villa Borghese: chegar, vinho na tenda, noite com Goethe                 | `VILLA_VISITED`, `vinho_tenda`, `noite_goethe`                                                                                                   | Missão em ordem                               | [Teste], [Estático]                                            |
| 8   | Cap. IV, restaurante peruano: encontro, receita, refeição dividida                 | `encontro_peruano`, receita aprendida, `shared_meal_first`                                                                                       | Missão                                        | [Teste], [Estático]                                            |
| 9   | Cap. V, O Impostor do UBA: partida, vitória, cerveja                               | `impostor_partida`, `impostor_vitoria`, `cerveja_com_babi`                                                                                       | Missão ("A Princesa Babi está no UBA")        | [Teste], [Estático]                                            |
| 10  | Cap. VI, UNESP e biblioteca                                                        | `UNESP_VISITED`, `biblioteca_estranha`, ilustração, bibliotecária, mural das 40s, relação na Cartografia → `passagem_secreta`, `dungeonUnlocked` | Missão passo a passo                          | [Save injetado] + [Jogado] (entrada pela rua, após a correção) |
| 11  | Arquivo Proibido (masmorra): chave ou símbolos, três livros, cofre, `chave_camara` | flags do `dungeon`                                                                                                                               | Pistas locais (sem lembrete antes da estátua) | estátua [Jogado]; enigmas [Teste], [Estático]                  |
| 12  | Lich: Fases I–IV com checkpoints `lich_cp_*`                                       | `bossesDefeated: lich`                                                                                                                           | Dicas na tela; Babi na Fase III               | [Save injetado] + [Jogado] (bots)                              |
| 13  | Rede de Afetos e aftermath                                                         | `lich_resolvido`, marco `rede_de_afetos`                                                                                                         | Cena na biblioteca                            | [Jogado]                                                       |
| 14  | Mensagem final                                                                     | `FinalMessageScene` → `mensagem_final_vista`                                                                                                     | —                                             | [Jogado] (o texto não foi alterado)                            |
| 15  | Encerramento do Cap. VI                                                            | último objetivo `lich` e outro → `capitulo_4` (só **depois** da mensagem)                                                                        | Falas de pós-jogo do BMO                      | [Jogado], [Teste]                                              |
| 16  | Pós-jogo                                                                           | exploração livre; "Mensagem" e "Rede de Afetos" no menu do BMO; comentário do BMO uma vez                                                        | —                                             | [Jogado], [Teste]                                              |

**Integração completa [Teste]:** `adventure/campaign.test.ts` (novo) percorre do save vazio ao pós-jogo.

- Usa as funções que as cenas chamam (prólogo, capítulos, Enchiridion, checkpoints do Lich, `markLichDefeated`, `completeAftermath`, `markMessageViewed`).
- Faz **salvar → recarregar (`parseSave`) depois de cada passo** e confere três coisas:
  - nenhum passo volta a ficar pendente;
  - sempre há uma missão visível quando nada está para disparar;
  - o Cap. VI só fecha depois da mensagem.
- Inclui ordem alternativa: a Villa, uma receita e uma refeição dividida feitas durante o Cap. II são contadas em silêncio depois.

### Ordens alternativas verificadas

| Ordem                                                                                            | Resultado                                                                              | Verificação                           |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ------------------------------------- |
| Sair de casa antes do primeiro fenômeno                                                          | permitido; nada dispara lá fora (P3, CAMP-4)                                           | [Estático]                            |
| Objetivos de capítulos futuros feitos antes (Villa, receita, refeição, gato, dança, Gi, cerveja) | contam em silêncio quando o capítulo abre                                              | [Teste] (integração)                  |
| UNESP, biblioteca ou mural antes do Cap. VI                                                      | ficam dormentes; nada é registrado                                                     | [Estático]                            |
| Entrar na biblioteca pela rua, sem cruzar a portaria                                             | **era P1** (Cap. VI nunca fechava); corrigido                                          | [Teste] + [Jogado]                    |
| Vinho e Goethe sem passar por uma zona de portão da Villa                                        | **era P2** (Cap. IV nunca abria); corrigido                                            | [Teste]                               |
| Pular a bibliotecária (só o mural)                                                               | satisfaz o objetivo                                                                    | [Estático]                            |
| Viagem rápida ou Transit                                                                         | só para lugares já descobertos; não pula história (exceção P3, CAMP-4)                 | [Estático]                            |
| Fechar o jogo em cada etapa do final                                                             | retoma corretamente: aftermath na biblioteca, mensagem no próximo mapa, Cap. VI espera | [Estático], [Teste]                   |
| Perder ou sair da luta do Lich; recarregar no meio                                               | retoma no último checkpoint                                                            | [Jogado] (reload na Fase II), [Teste] |
| Ignorar todas as anomalias                                                                       | nada da campanha lê anomalias; a câmara tem falas para quem não viu nenhuma            | [Teste], [Estático]                   |

---

## 2. Matriz de sistemas

"Obrigatório por design" significa que um capítulo pede aquilo explicitamente em `cartography/chapters.ts`. Nada opcional ficou obrigatório por acidente.

| Sistema                             | Entrada                                                        | Recompensas                                                  | Persistência                             | Opcional?                                                                                 | Verificação                         |
| ----------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------- |
| Catedex / gatos                     | A num gato; menu do BMO                                        | ficha + conhecimentos, memórias, título Amigo dos Gatos, nós | `catedex`, `memories`, `achievements`    | Completar, sim. Conhecer Sirius ou Siena é obrigatório no Cap. II (ambos sempre aparecem) | [Jogado] (Catedex, Sirius), [Teste] |
| Discos                              | vitrola da Babi, vinil do Cabaret, caixa de som do UBA         | "Novo disco" (uma vez), nós                                  | `rhythm.records`                         | Colecionar, sim. Ouvir um disco com a Babi é obrigatório (Cap. II)                        | [Jogado], [Teste]                   |
| Ritmo / dança                       | vitrola "Dançar", menu da Babi, UBA                            | recordes, 5 desafios, Funk no pátio, título Pé de Valsa      | `rhythm.*`                               | Uma dança é obrigatória (Cap. II); o resto é opcional; não dá para "perder"               | resultados [Jogado]¹, [Teste]       |
| Cozinha / chef                      | sineta do restaurante                                          | receitas, refeições, título Chef de Lima                     | `restaurant`, `cooking`                  | Uma receita e uma refeição são obrigatórias (Cap. IV); ingredientes repõem                | [Teste], [Estático]                 |
| Páginas de receita                  | quadro da lhama, prateleira, Tempietto, masmorra, baú pós-Lich | página → receita                                             | `restaurant.recipes`                     | Sim                                                                                       | [Teste]                             |
| BMO Transit                         | apresentação com 3+ estações; menu do BMO                      | peças, itens, viagens/km                                     | `transit`                                | Sim                                                                                       | [Teste], [Estático]                 |
| O Impostor                          | mesa do UBA ou menu da Babi (com ela presente)                 | eventos, carta, 2 títulos                                    | `narrative`, `minigames`, `achievements` | Obrigatório no Cap. V; tentativas ilimitadas                                              | [Teste], [Estático]                 |
| Teatro / Lestat                     | Lestat no UBA → ingresso → porta no bosque                     | roupa Louis, 3 finais, 2 títulos                             | `theatre`, `player`                      | Sim                                                                                       | [Teste], [Estático]                 |
| Afeto (beijo, deitar junto, Lestat) | menus contextuais, só com a pessoa presente                    | nenhuma; recusar não pune                                    | —                                        | Sim                                                                                       | [Estático]                          |
| Títulos                             | 16; regras em `titles/rules.ts`                                | toasts                                                       | `achievements`, `player.title`           | Sim                                                                                       | [Teste]                             |
| Hipóteses                           | toast; jogadas pela Cartografia                                | linhas rosa, desenho livre                                   | `affectionNetwork`                       | Sim (a rede do Lich tem fallbacks)                                                        | [Teste]                             |
| Descobertas (18)                    | lugares e objetos                                              | `descoberta_*`, conhecimentos                                | `narrative`                              | Sim (um teste garante que a história nunca espera por elas)                               | [Teste]                             |
| Companhia da Babi                   | menu dela: convidar, continuar, dispensar, atividades          | `activity_*`                                                 | `companions`                             | Segui-la é necessário em alguns passos (Cap. III/IV)                                      | [Teste], [Estático]                 |
| Memórias (12)                       | mapas e cenas                                                  | memória + nó                                                 | `memories`                               | Sim (nenhum capítulo lê memórias)                                                         | [Teste]                             |
| Amigos (Gi, Annie, Vic, Belly)      | conversas                                                      | nós e conexões                                               | `narrative`                              | Sim (só vencer a Gi é obrigatório)                                                        | [Teste]                             |

¹ A tela de resultados foi desenhada no jogo com dados forçados (pior caso). Uma música inteira não foi jogada com input real nesta auditoria.

**Recompensas:** todas são concedidas uma vez, de forma idempotente. A exceção era o título **Chef de Lima**, que era impossível (P1, corrigido). A Pé de Valsa podia escapar numa rodada com menos pontos (corrigido).

---

## 3. Cenários testados

### 3.1 Jogados no navegador

**Antes das correções (save novo, sessão anterior desta auditoria):**

1. Tela de título → "Nova aventura" → BMO acorda → cartão do Projeto Cartografia.
2. Carinho no Tocheco → Fenômeno 001 + anomalia "registro".
3. ▲ → menu do BMO → Cartografia (D-pad, A, B).
4. Objetivo "explorar" → saída pela porta → chamado da Babi e pontos-guia → porta do Golden Park → chegada → cartão do Cap. II e missão (0/4).
5. Vitrola → coleção → "Ouvir com a Babi no sofá" → levantar com B → objetivo "disco" concluído.
6. B no mapa → volta à cara do BMO. Recarregar → progresso mantido, retoma no início da cena.
7. Bug CAMP-1 reproduzido: sem passar pela portaria, entrar na biblioteca não descobre a UNESP.

**Final do jogo [Save injetado → Jogado]:**

8. Masmorra: estátua + anomalia do livro (o bug PACE-1 foi reproduzido: o lembrete disparou na primeira entrada).
9. Trono → introdução do Lich.
   - Fase I vencida por bot, com uma queda e nova tentativa.
   - Fase II (desafio dos gatos): respostas erradas só dão dicas; START é ignorado durante os desafios.
10. Recarregar no meio da Fase II → retoma na Fase II.
11. Fase III (entrada pelo checkpoint): revelação da Rede de Afetos, nós reacendidos pelo bot, Babi entra.
12. Fase IV vencida pelo bot → aftermath na biblioteca. O bug PACE-5 foi observado: toasts "Novo título!" no silêncio do final.
13. Mensagem final → "A: continuar" → Cap. VI fecha (`capitulo_4`) → pós-jogo:
    - menu do BMO com Rede de Afetos e Mensagem;
    - saída para a cidade e exploração livre.

**Depois das correções (nesta sessão):**

14. Save no início do Cap. VI **sem a UNESP descoberta** → entrar na biblioteca pela rua → objetivo "a UNESP" concluído. Os passos seguintes do Cap. VI avançam na biblioteca até "o guardião". (CAMP-1 ✔)
15. Estante secreta → descer pela passagem de verdade → **nenhum lembrete na primeira entrada** → olhar a estátua → `estatua_vista` + anomalia do livro na hora. (PACE-1 ✔)
16. Segurar ▲ (START) duas vezes na tela de título → a tela não muda (capturas idênticas). (UI-4 ✔)
17. Fechar um diálogo com A e apertar B 124 ms depois → o jogo continua. B depois disso → volta à cara do BMO, como projetado. (UI-3, parte objetiva ✔)
18. Fonte regenerada, desenhada no jogo: "Às vezes…", "À noite…", "Miau~" e a dica mais longa possível da Fase III (86 caracteres), que quebra em duas linhas centralizadas dentro da tela. A dica foi desenhada com os mesmos parâmetros do HUD do Lich, **não durante a luta**. (UI-6, UI-1 ✔)
19. Resultados do ritmo, pior caso: recorde novo, três desafios, notas longas, fala da Babi. Tudo cabe sem sobreposição. (UI-2 ✔)
20. Catedex do Sirius com todos os 17 conhecimentos → os 8 comportamentos aparecem. (UI-10 ✔)

**Não jogados nesta auditoria** (cobertos só por testes e leitura de código):

- os caminhos da Villa (vinho/Goethe), do restaurante (cozinhar, encontro) e do Impostor;
- teatro, Transit, uma música inteira com input real;
- os enigmas da masmorra (chave, símbolos, livros, cofre);
- a Fase II do Lich do começo ao fim com input humano.

### 3.2 Testes automatizados

`npx vitest run`: 57 arquivos (1 pulado), **1178 testes passando**, 1 pulado. `npm run typecheck`, `npx eslint src/features/games src/dev` e prettier nos arquivos alterados: limpos.

Testes novos ou atualizados (cada correção com teste foi conferida falhando sem a correção):

| Teste                                                    | Cobre                                                                                                          |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `adventure/campaign.test.ts` (novo)                      | campanha inteira, save → load a cada passo, ordem alternativa, sem softlock nem dependência circular, pós-jogo |
| `cartography.test.ts` › arrival objectives               | Villa por vinho/Goethe; UNESP pela biblioteca; nó correspondente (CAMP-1/2)                                    |
| `anomalies.test.ts` › stone book                         | lembrete do livro só depois da estátua vista (PACE-1)                                                          |
| `anomalies.test.ts` › hypothesis pending                 | lembrete da Cartografia espera a hipótese pendente (PACE-2)                                                    |
| `save-system.test.ts` › new game while storage fails (2) | "Nova aventura" com armazenamento falhando não apaga a aventura atual (SAVE-1)                                 |
| `titles.test.ts` › Chef de Lima                          | título alcançável; carbonara secreta e pratos sem etapas fora da conta (OPT-1)                                 |
| `rhythm.test.ts` › best class                            | classe Estrela mantida numa rodada com menos pontos; Pé de Valsa (OPT-5)                                       |

### 3.3 Inspeção estática

Seis auditorias de leitura, cada uma com relatório próprio: campanha, sistemas opcionais, narrativa, avisos, UI no aparelho e saves/assistente.

- 161 falas aprovadas de `dialogue-to-write.md` foram conferidas uma a uma: 158 batem exatamente. As 3 restantes eram esperadas (placeholder removido, sugestão de clima, troca já aprovada). **Nenhuma fala dela foi alterada.**

---

## 4. Bugs encontrados e corrigidos

| ID             | P       | Problema                                                                                                                                                                                                      | Correção                                                                                                                                                                                                                                                                        | Verificação                                                                            |
| -------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| CAMP-1         | **P1**  | Cap. VI "Vá até a UNESP" ficava pendente para quem entrava na biblioteca pela rua: 97% da UNESP é alcançável sem cruzar uma zona. O capítulo nunca fechava e a missão do pós-jogo continuava pedindo a UNESP. | `UNESP_VISITED` = UNESP **ou** biblioteca, no objetivo e no nó (`cartography/content.ts`, `chapters.ts`)                                                                                                                                                                        | [Teste] + [Jogado]                                                                     |
| OPT-1          | **P1**  | Título Chef de Lima impossível: contava pratos sem etapas e a carbonara secreta                                                                                                                               | conta só os pratos do cardápio que dá para cozinhar (`titles/rules.ts`)                                                                                                                                                                                                         | [Teste]                                                                                |
| PACE-1         | **P1**  | Na primeira entrada no Arquivo Proibido, o BMO falava da "estátua quebrada" que Luís ainda não tinha visto (atrás de um portão)                                                                               | evento `estatua_vista` gravado ao olhar a estátua; o lembrete do livro só vale depois dele                                                                                                                                                                                      | [Teste] + [Jogado]                                                                     |
| SAVE-1         | **P1**  | "Nova aventura" com armazenamento falhando apagava a aventura atual ("Continuar" sumia)                                                                                                                       | aborta se o save atual não for gravado antes; se o novo falhar, restaura o anterior (`state/session.ts`)                                                                                                                                                                        | [Teste]                                                                                |
| UI-1           | **P1**  | Fase III do Lich: dica "X e Y: …" cortada dos dois lados (até 513 px numa tela de 400)                                                                                                                        | dica com quebra de linha, centralizada, crescendo para cima (`lich/views.ts`)                                                                                                                                                                                                   | [Jogado]²                                                                              |
| UI-2           | **P1**  | Resultados do ritmo: linhas caíam para fora da tela; a fala da Babi era cortada na dança obrigatória do Cap. II                                                                                               | layout refeito: fala da Babi na coluna esquerda, desafios numa linha, rodapé que cresce conforme o texto (`RhythmScene.ts`, `rhythm/content.ts`)                                                                                                                                | [Jogado]²                                                                              |
| UI-6           | **P1**³ | A fonte não tinha "À" nem "~": "Às vezes" aparecia como "s vezes" em 5 falas, "Miau~" como "Miau"                                                                                                             | glifos adicionados ao gerador e fonte regenerada (123 caracteres); os textos dela não mudaram                                                                                                                                                                                   | [Jogado]                                                                               |
| CAMP-2         | P2      | Cap. III: vinho e Goethe feitos sem cruzar uma zona da Villa → o Cap. IV nunca abria                                                                                                                          | `VILLA_VISITED` = Villa, vinho **ou** Goethe                                                                                                                                                                                                                                    | [Teste]                                                                                |
| PACE-2         | P2      | Lembrete "algo mudou na Cartografia" gasto enquanto uma hipótese esperava (a Cartografia oferece a hipótese primeiro)                                                                                         | anomalias da Cartografia não ficam alcançáveis com hipótese pendente                                                                                                                                                                                                            | [Teste]                                                                                |
| CAMP-3 / OPT-2 | P2      | Depois do teatro, Babi ficava "esperando" na porta e sumia da rotina (casa, UBA do Cap. V) sem aviso                                                                                                          | ao voltar do teatro, ela volta a acompanhar                                                                                                                                                                                                                                     | [Estático]                                                                             |
| PACE-4         | P2      | Com vários objetivos concluídos juntos, o primeiro toast dizia "Agora: Vença…" logo depois da vitória                                                                                                         | "Agora:" só no último toast da leva                                                                                                                                                                                                                                             | [Estático]                                                                             |
| PACE-5         | P2      | Toasts "Novo título!" quebravam o silêncio do aftermath e da mensagem final                                                                                                                                   | títulos não são celebrados durante o aftermath nem a mensagem; aparecem depois, no pós-jogo                                                                                                                                                                                     | [Estático] (bug visto ao vivo antes)                                                   |
| PACE-7         | P2      | O comentário de pós-jogo do BMO e uma cena da história podiam abrir dois diálogos ao mesmo tempo (um invisível segurava os botões)                                                                            | a verificação da história espera se o comentário já começou                                                                                                                                                                                                                     | [Estático]                                                                             |
| NAR-1          | P2      | Refeição dividida: duas narrações seguidas dizendo a mesma coisa                                                                                                                                              | a linha genérica sai quando as falas dela vêm em seguida; as falas dela ficam                                                                                                                                                                                                   | [Estático]                                                                             |
| NAR-5          | P2      | "na frente do As 40s" (o resto do jogo diz "das 40s") nos nós da Vic e da Belly                                                                                                                               | "na frente das 40s" no código **e** em `dialogue-to-write.md` §6 (texto escrito pelo Claude, não por ela)                                                                                                                                                                       | [Estático]                                                                             |
| UI-3           | P2      | Um B a mais depois de um diálogo saía da aventura inteira                                                                                                                                                     | B ignorado por 450 ms depois que um diálogo ou menu fecha; **e**, por decisão da autora, B no mapa pergunta "Sair da aventura?" (Continuar / Sair; o cursor começa em Continuar)                                                                                                | [Jogado]                                                                               |
| UI-4           | P2      | Segurar ▲ (START) na tela de título saía do jogo; nada ensinava a pausa                                                                                                                                       | START ignorado no título; por decisão da autora, "segure ▲: pausa" aparece no mapa uma vez por abertura do jogo (canto inferior direito, 6 s, no primeiro momento livre), sempre na barra de controles da cozinha, e "segure ▲: sair" nos cartões do Impostor                   | título e mapa [Jogado]; cozinha e Impostor [Estático] + largura medida na fonte (cabe) |
| UI-7           | P2      | Teatro: o menu de identidade voltava com o cursor em "Aceitar a identidade de Louis" (tragédia irreversível)                                                                                                  | o cursor fica na última opção escolhida                                                                                                                                                                                                                                         | [Estático]                                                                             |
| UI-8           | P2      | Ritmo: "Ouvir prévia" ficava muda (era parada no primeiro redesenho)                                                                                                                                          | a prévia só para quando o cursor ou a dificuldade mudam                                                                                                                                                                                                                         | [Estático] (precisa ouvir no aparelho)                                                 |
| UI-10          | P2      | Catedex: o último comportamento do Sirius sumia sem aviso                                                                                                                                                     | espaçamento adaptativo (6 → 3 → 1 px)                                                                                                                                                                                                                                           | [Jogado]                                                                               |
| OPT-4          | P2      | A dança do Cap. II contava ao desistir da música pelo menu da Babi e no UBA, mas na vitrola exigia terminar                                                                                                   | decisão da autora: tentar basta. Na vitrola, escolher "Dançar com a Babi" agora também conta                                                                                                                                                                                    | [Estático]                                                                             |
| NAR-6          | P2      | "Um céu azul de São Paulo." (o jogo se passa em Bauru)                                                                                                                                                        | "Um céu azul de Bauru. Raro e precioso. Vale a foto." (decisão da autora)                                                                                                                                                                                                       | [Estático]                                                                             |
| NAR-2          | P2      | "Um aventureiro! Você aceita missões ou veio só pela cerveja?" dito por três frequentadores do UBA na mesma visita (roupa Finn); o mesmo com as falas compartilhadas das roupas russa e Louis                 | uma fala de roupa já dita na visita não se repete: o próximo frequentador usa a fala dele (decisão da autora)                                                                                                                                                                   | [Estático]                                                                             |
| UI-5           | P2      | "▲" era o triângulo em umas telas e a seta para cima no Transit; o Transit ainda mostrava "SELECT" e "START", que o aparelho não tem                                                                          | conferido com os botões mapeados (vermelho = A, verde = B, toque no triângulo = "▲", segurar = "segure ▲", como no manual): "▲▼:" do Transit virou "Setas:", "SELECT: vista" virou "▲: vista", "START: concluir/OK" virou "segure ▲: concluir/OK" (decisão da autora)           | largura medida na fonte (cabe)                                                         |
| UI-14          | P2      | Julgamento do teatro sem pausa; B e START repetiam o depoimento                                                                                                                                               | segurar ▲ nos menus do julgamento abre Continuar / Configurações / Voltar ao menu principal; sair pergunta "Sair do julgamento?" e o julgamento recomeça na volta, com as evidências (o mesmo que fechar o jogo no meio); B continua repetindo o depoimento (decisão da autora) | [Jogado] (pausa)                                                                       |
| NAR-7          | P2      | O músico dizia que o Lestat "só aparece" com a roupa de vampiro, mas ele fica sempre no UBA                                                                                                                   | "Ele só conversa com quem chega vestido para a ocasião." O Lestat continua sempre lá: é onde o Luís volta para o espetáculo, e o "Confundi você com alguém" dele é a pista da roupa (decisão da autora)                                                                         | [Estático]                                                                             |
| PACE-3         | P2      | Toasts ficavam por baixo do cartão de capítulo: "Capítulo concluído" ficava legível ~0,5 s, e o anúncio de uma hipótese podia se perder                                                                       | a fila de toasts espera enquanto o cartão está aberto; o toast que estava na tela volta para o começo da fila e aparece depois (`Toast.hold`/`release`)                                                                                                                         | [Jogado]                                                                               |
| SAVE-2         | P2      | Backend: um save de outra aventura (sem `force`) substituía o atual sem girar os backups; na escrita seguinte a aventura anterior sumia dos backups                                                           | os backups giram na troca de `saveId` e na escrita seguinte, então o último save da aventura anterior fica em `backup-2`/`backup-3`                                                                                                                                             | [Teste] (`test_saves.py`)                                                              |
| OPT-5          | P3      | Classe Estrela perdida numa rodada com menos pontos → Pé de Valsa podia escapar                                                                                                                               | a melhor classe alcançada é mantida                                                                                                                                                                                                                                             | [Teste]                                                                                |
| OPT-6          | P3      | Desistir de "Investigar a relação" apagava a linha rosa que Luís tinha desenhado                                                                                                                              | a linha volta se nada foi conectado                                                                                                                                                                                                                                             | [Estático]                                                                             |
| OPT-7          | P3      | Carta da Madeleine perdida por uma visita se o jogo fechasse na primeira conversa                                                                                                                             | a carta é dada enquanto ainda não estiver com Luís                                                                                                                                                                                                                              | [Estático]                                                                             |
| OPT-9 / SAVE-8 | P3      | Cartões de recompensa do teatro (roupa Louis) perdidos se o jogo fechasse no retorno                                                                                                                          | `afterShow` só é limpo depois dos cartões                                                                                                                                                                                                                                       | [Estático]                                                                             |
| NAR-13         | P3      | Painel de dev sugeria "Põe um timer de 5 minutos." (recurso removido)                                                                                                                                         | trocado por "Me conta uma piada curtinha."                                                                                                                                                                                                                                      | [Estático]                                                                             |
| NAR-8          | P3      | "Esse desenho me parece familiar..." voltava depois de "Mas esse desenho é meu."                                                                                                                              | o pensamento só aparece antes de o Luís reconhecer o mural (`muralRecognized`)                                                                                                                                                                                                  | [Estático]                                                                             |
| NAR-9          | P3      | Título Caçador de Lich: "BMO ficou escondido", mas o BMO luta nas Fases II–IV                                                                                                                                 | "O Lich era assustador. BMO tremeu. Luís não." (decisão da autora)                                                                                                                                                                                                              | [Estático]                                                                             |
| NAR-10         | P3      | `narrative-ending.md` listava falas do pós-Lich que não estão no jogo                                                                                                                                         | o doc agora segue o código (nome revelado na Fase III, `NETWORK_TEXT`; pós-Lich em `ENDING_TEXT`)                                                                                                                                                                               | [Estático]                                                                             |
| NAR-14         | P3      | "guerreiro Luís" / "princesa Babi" em minúscula em 5 lugares; "a BMO"; "da UBA"                                                                                                                               | "Guerreiro Luís", "Princesa Babi", "ao BMO", "do UBA" (decisão da autora). "Oi, guerreiro Lui!" ficou como você escreveu                                                                                                                                                        | [Estático]                                                                             |
| PACE-9         | P3      | "Agora não" numa hipótese fazia ela ser oferecida de novo a cada abertura da Cartografia, sem jeito de recusar                                                                                                | continua assim, e agora há "Não": aquela hipótese não é mais oferecida; as próximas vêm no tempo delas (decisão da autora)                                                                                                                                                      | [Teste]                                                                                |
| PACE-12        | P3      | `pista_goethe` dizia "quando esteve aqui pela última vez" em qualquer ponto da cidade                                                                                                                         | "…quando esteve na Villa pela última vez." (decisão da autora)                                                                                                                                                                                                                  | [Estático]                                                                             |
| OPT-12         | P3      | Desafio "Pé de valsa" (UBA) e título "Pé de Valsa" com o mesmo nome e condições diferentes                                                                                                                    | o desafio se chama "Arrasta-pé" (o id fica, por causa dos saves)                                                                                                                                                                                                                | [Estático]                                                                             |
| CAMP-4         | P3      | Antes do primeiro fenômeno a porta deixava o Luís sair para uma cidade sem nada; a viagem rápida pulava o bloqueio da Cartografia                                                                             | BMO segura na porta: "Espera! BMO quer procurar um rastro aqui no apartamento primeiro." (só em casa; um save antigo que já saiu pode voltar); a viagem rápida respeita os dois bloqueios                                                                                       | [Jogado] (porta)                                                                       |
| Pergunta final | —       | A pergunta quebrava como "…minha rede de / afetos?"                                                                                                                                                           | quebra equilibrada calculada na cena (`ending/balance.ts`): "Você quer constituir / minha rede de afetos?". O texto e `finalMessage.ts` não mudaram                                                                                                                             | [Jogado]                                                                               |

² Desenhado no jogo com os mesmos parâmetros e dados de pior caso. Não foi alcançado jogando a luta ou a música inteira.
³ Na auditoria de UI veio como P2. Subi para P1 porque o texto aparece errado em falas do caminho principal.

**Tentativa revertida (OPT-3):** usar o status de disco calculado nas condições da Cartografia e das descobertas desbloquearia "Lover" desde o início. Isso mudaria a escolha dos desafios da Fase II do Lich, listas de nós e uma pista, o que já é um efeito de conteúdo. Revertido; fica como P2 pendente (§7.1).

---

## 5. Compatibilidade de saves

- **Formato:** schema v2 único. A migração v1→v2 é testada. Seções novas (ritmo, teatro, Transit, Catedex, companhia, cozinha, rede) entram com valores padrão pelo `parseSave`, sem mudar a versão.
- **Saves antigos reais (2 e 9/12):** validam, dão o mesmo resultado se lidos duas vezes e não perdem nada; só ganham padrões. O resumo, `nextChapterStep`, a apresentação do Transit e os lembretes calculam sem erro. [Estático] + scripts da auditoria de saves.
- **Esta auditoria não mudou o formato do save.** A única chave nova é o evento `estatua_vista`, uma string livre em `narrative.completed` que saves antigos simplesmente não têm.
  - Um save antigo que já viu a estátua e ainda não teve a anomalia do livro só recebe o lembrete depois de olhar a estátua de novo, o que é coerente com a fala.
- **Retomada [Teste + Jogado]:** cada passo da campanha sobrevive a salvar → recarregar (teste de integração). Ao vivo: recarregar no Cap. II e no meio da Fase II do Lich.

| Interrupção                       | O que fica salvo                                                               | Ao recarregar                                            |
| --------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------- |
| Cena da história, cartão ou outro | evento gravado depois das falas                                                | a cena repete (nada em dobro)                            |
| Cozinha                           | nada até o commit atômico                                                      | volta à cozinha com os ingredientes                      |
| Ritmo                             | commit no fim da música                                                        | música em andamento: nada salvo                          |
| Impostor                          | uma atualização no fim da partida                                              | a partida repete                                         |
| Lich                              | checkpoints por fase                                                           | retoma no início da fase                                 |
| Aftermath / mensagem              | `lich_resolvido` / `mensagem_final_vista`                                      | repete na biblioteca / no próximo mapa; o Cap. VI espera |
| Teatro                            | visita e evidências                                                            | mesma visita; o julgamento repete                        |
| Queda de energia                  | perde no máximo 0,4 s de mudanças importantes, 5 s de normais, 45 s de posição | o journal local cobre a diferença                        |

- **Resumo da Aventura e assistente: somente leitura, confirmado [Estático].**
  - O assistente tem `get_adventure`, `get_game_status`, `open_game` e `resume_game`. `resume_game` exige progresso existente e não cria jogo novo.
  - Só o próprio jogo grava (`PUT /api/game/saves`) e a troca de pasta em "Meus dados".
  - O resumo não contém a mensagem final. O único sinal do final é o status da campanha (`lich_defeated` / `ended`) e o estágio 4 da Cartografia.

---

## 6. Avisos e ritmo

- **Lembretes:** apontam lugares, nunca dão a solução. Cada um dispara uma vez e só se já estava devido quando Luís entrou no mapa.
- **Nada opcional bloqueia:** nenhum capítulo, final ou passo obrigatório lê descobertas, anomalias ou hipóteses.
- **Durante minigames:** nenhuma interrupção modal dispara; as verificações de história e de títulos ficam pausadas.
- **Pendências de empilhamento** (P2, §7.1): toasts por baixo do cartão de capítulo (PACE-3), aviso de lugar e toasts no mesmo ponto (PACE-6), sem limite de uma fala opcional por visita (PACE-8).

---

## 7. Pendências

### 7.1 Objetivas, não corrigidas (nenhuma bloqueia a campanha)

| ID              | P             | Problema                                                                                                                                                                                  | Sugestão                                                                                            |
| --------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| PACE-6          | P2            | "Novo local descoberto!" e os toasts usam filas diferentes no mesmo ponto e se cobrem                                                                                                     | fila única                                                                                          |
| PACE-8          | P2            | Sem limite de uma fala opcional do BMO por visita; lembretes podem vir em mapas seguidos                                                                                                  | limite por visita e intervalo entre lembretes                                                       |
| OPT-3           | P2            | O nó "Lover", suas conexões e a pista `pista_disco_uba` só destravam depois da primeira música terminada ou ouvida no UBA (atraso, não perda)                                             | atualizar os discos ao carregar; mexe na escolha dos desafios do Lich, por isso não foi feito no RC |
| SAVE-5          | P3            | Dança na casa da Babi interrompida na tela de resultados: a dança fica salva e o objetivo do Cap. II só é registrado ao sair do ritmo (dá para refazer; com "tentar basta" o risco caiu)  | registrar a atividade no mesmo commit da dança                                                      |
| SAVE-3          | P2 (suspeito) | Depois de restaurar em "Meus dados", a sessão antiga do jogo ainda pode gravar por cima                                                                                                   | encerrar a sessão antes da troca                                                                    |
| SAVE-4          | P2            | Após recuperação de um save corrompido, a aventura pode faltar nos backups                                                                                                                | gravar logo após recuperar; coletar o `backup-N` mais novo                                          |
| SAVE-6          | P2            | Uma build mais antiga descarta seções novas do save; `gameVersion` é sempre 0.1.0                                                                                                         | preservar chaves desconhecidas ou carimbar a versão                                                 |
| UI-9            | P2            | Mapa: a lista de memórias do Up Club passa do painel com as 5 encontradas                                                                                                                 | janela com rolagem                                                                                  |
| UI-11, UI-12    | P2            | Transit: dica do popup vaza do painel; o banner cobre a estação Peruano                                                                                                                   | redimensionar o painel; banner embaixo                                                              |
| UI-13           | P2            | Impostor: 6 de 270 pistas transbordam a linha                                                                                                                                             | painel que cresce                                                                                   |
| UI-15, UI-16    | P2            | Cozinha: 6º item do empratamento sob a barra; dica de melhoria sob o menu                                                                                                                 | ajustar layout (confirmar no aparelho)                                                              |
| CAMP-3 (resto)  | P3            | Se Babi entrou seguindo na masmorra, ela fica "esperando" na biblioteca no pós-jogo (basta falar com ela)                                                                                 | retomar ao fim do aftermath                                                                         |
| OPT-8           | P3            | Títulos do Impostor podem vir fora de ordem ("Título melhorado!" antes do primeiro)                                                                                                       | —                                                                                                   |
| OPT-10          | P3            | Peça do Transit volta a "???" se uma linha for apagada                                                                                                                                    | contador vitalício ou ajuste no doc                                                                 |
| OPT-11          | P3            | "Funk no pátio" não dá para concluir no Pages (as músicas são ignoradas pelo git)                                                                                                         | esconder a missão sem as músicas (decisão criativa)                                                 |
| PACE-11         | P3            | Toasts na fila somem ao trocar de mapa                                                                                                                                                    | levar a fila para o mapa seguinte                                                                   |
| SAVE-8 (resto)  | P3            | "Novo disco descoberto!" é marcado como anunciado antes de ser dito                                                                                                                       | —                                                                                                   |
| SAVE-9, SAVE-10 | P3            | A retomada pode cair no mapa anterior; tempo parado não conta; detalhes do backend                                                                                                        | —                                                                                                   |
| UI-P3a–f        | P3            | Lista da auditoria de UI: aba de nome vazia em narrações, B em "Conversar" fecha o menu do BMO (intencional no código), Configurações só sobem, setas ausentes em listas do Transit, etc. | —                                                                                                   |
| Novo            | P3            | Dica da Fase III com dois-pontos duplos: "O desenho que antecedeu a descoberta e Enchiridion: ilustração incompleta: descoberta."                                                         | formato da dica com títulos que já têm ":"                                                          |

### 7.2 Decisões criativas para a autora

Nada disto bloqueia a 1.0. Nenhuma fala foi reescrita.

1. ~~**UI-3:** confirmação ao sair com B~~ — **aprovado e feito** (§4).
2. ~~**UI-4:** ensinar "segure ▲: pausa"~~ — **aprovado e feito** (§4).
3. ~~**UI-5:** nomes ▲ / SELECT / START~~ — **feito**, conferido com os botões mapeados (§4).
4. ~~**OPT-4:** a dança conta ao tentar?~~ — **sim**; a vitrola agora segue a mesma regra (§4).
5. ~~**Chef de Lima:** a carbonara secreta deveria contar?~~ — **não precisa**; fica como está.
6. ~~**NAR-2:** fala de aventureiro repetida no UBA~~ — **feito** (§4).
7. ~~**NAR-3:** "Fica feliz por uns cinco minutos" (Mesa de estudos da UNESP) e "Luís finge que entrou um cisco no olho."~~ — **mantidas pela autora** como estão, com a aba de nome "Luís".
8. ~~**NAR-4:** "Irmão do Virgílio" / "Irmão do Tocheco"~~ — **é verdade**; fica como está.
9. ~~**NAR-6:** "céu azul de São Paulo"~~ — **trocado para Bauru** (§4).
10. ~~**NAR-7:** Lestat "só aparece" com a roupa~~ — **feito**: o Lestat fica sempre no UBA e o músico diz "Ele só conversa com quem chega vestido para a ocasião." (§4).
11. ~~**NAR-8:** "Esse desenho me parece familiar..." repetido~~ — **feito** (§4).
12. ~~**NAR-9:** título do Caçador de Lich~~ — **feito**: "BMO tremeu" (§4).
13. ~~**NAR-14:** maiúsculas, "a BMO", "da UBA"~~ — **feito** (§4).
14. ~~**PACE-9:** "Agora não" numa hipótese~~ — **fica**, e agora há também "Não" (§4).
15. ~~**PACE-10:** dois avisos para gato, lugar, memória ou receita novos~~ — **mantidos** pela autora.
16. ~~**PACE-12:** pista do Goethe~~ — **feito**: "quando esteve na Villa" (§4).
17. ~~**CAMP-4:** fala do BMO na porta antes do primeiro fenômeno~~ — **feito** (§4).
18. ~~**OPT-12:** dois "Pé de Valsa"~~ — **feito**: o desafio virou "Arrasta-pé" (§4).
19. ~~**UI-14:** pausa no julgamento~~ — **feito**, com saída (§4).
20. ~~**Mensagem final (só visual):** quebra da pergunta~~ — **feito** na cena, sem tocar no texto (§4).
21. ~~**NAR-10:** qual doc vale~~ — **o código**; `narrative-ending.md` atualizado (§4).

### 7.3 Documentação desatualizada (P3, objetivo)

- `docs/cartography.md`:
  - :72 diz "Capítulos II–V" (são II–VI);
  - :87 lista 3 objetivos no Cap. II (são 4);
  - ~~:57 diz "(SELECT)" (é ▲)~~ (corrigido);
  - :92 diz que receitas só vêm do chef.
- `unesp/dungeon.ts:15`: a função `chapterVStarted` verifica o Cap. VI.
- `docs/save-system.md`: `beginEvent` / `narrative.pending` não são usados no jogo.
- `docs/narrative-bible.md` (prólogo), `docs/lich.md` (marcos antigos), `dialogue-to-write.md:21` (placeholder que já não existe).
- ~~`docs/affection.md` e `affection/content.ts:36` (presença do Lestat)~~ (corrigidos).
- `personal/README.md`: fotos dos gatos. O Catedex aponta para jpgs inexistentes e usa os retratos em pixel.
- Textos mortos: `DUNGEON_TEXT.bookSlots` "Cinco encaixes", `LOVER_ECHO`, `MEANING_TEXT.lich.lich`, `grantRhythmReward`.

---

## 8. Cenários pendentes de teste manual (no aparelho de 5")

Nada disso foi feito nesta auditoria; precisa do BMO real.

1. **Playthrough humano completo** a partir de um save novo, sem teleporte nem bots: a Villa, o restaurante (cozinhar de verdade), o Impostor, a masmorra com os enigmas e as quatro fases do Lich com input humano.
2. **Legibilidade:** fonte de 11 px (~1,9 mm) a um braço de distância, principalmente textos apagados, dourados e creme, e o indicador de save.
3. **▲ curto/longo:** o limite de 600 ms entre ▲ (menu do BMO) e segurar ▲ (pausa) está confortável?
4. **Sair com B:** a confirmação "Sair da aventura?" e a tolerância de 450 ms ficam confortáveis no aparelho? A dica "segure ▲: pausa" é legível no canto?
5. **Áudio:** a prévia do ritmo agora toca (UI-8); músicas de `personal/` presentes; autoplay.
6. **Sobreposições visuais pendentes:** UI-9, 11, 12, 13, 15, 16, o logo do título com o menu de configurações e o banner da masmorra.
7. **Toque:** toques acidentais no BMO do HUD.
8. **Quebra da pergunta final** na tela real (só visual).
9. **Saves no aparelho:** desligar no meio de uma cena e religar (journal × backend); restaurar em "Meus dados" e jogar logo depois (SAVE-3).
10. **Pages:** "Funk no pátio" sem as músicas (OPT-11).

---

## 9. Checklist de aceitação

| Critério                                                                       | Status      | Evidência                                                         |
| ------------------------------------------------------------------------------ | ----------- | ----------------------------------------------------------------- |
| A campanha vai do save novo ao pós-jogo sem softlock                           | ✅          | [Teste] integração; [Jogado] trechos 1–20                         |
| Sem dependência circular; flags gravadas por algo alcançável                   | ✅          | [Teste], [Estático]                                               |
| Ordens de exploração diferentes não travam nada                                | ✅          | [Teste], [Estático] (§1)                                          |
| Orientação sempre disponível quando há capítulo aberto                         | ✅          | [Teste] (missão nunca vazia)                                      |
| Sistemas opcionais funcionam e não viraram obrigatórios                        | ✅          | [Estático], [Teste] (§2)                                          |
| Recompensas concedidas (uma vez)                                               | ✅          | Chef de Lima e Pé de Valsa corrigidos [Teste]                     |
| Agência de Luís; autonomia da Babi; personalidade do BMO (sempre em 3ª pessoa) | ✅          | [Estático] narrativa                                              |
| Arco filosófico do BMO e do Lich; Lich nunca simpático                         | ✅          | [Estático], [Jogado] (luta)                                       |
| Afetos sem hierarquia; sem medidores; sem punição por distância ou recusa      | ✅          | [Estático]                                                        |
| Sem spoiler do final antes da hora                                             | ✅          | [Estático], testes de spoiler existentes                          |
| Exploração continua após o encerramento                                        | ✅          | [Jogado], [Teste]                                                 |
| Lembretes guiam sem dar a solução                                              | ✅          | [Estático]                                                        |
| Sem pilhas de interrupções                                                     | ⚠️ parcial  | PACE-1/2/3/4/5/7 corrigidos; PACE-6/8 pendentes (P2)              |
| Conteúdo opcional nunca bloqueia                                               | ✅          | [Teste]                                                           |
| Só D-pad, A, B, ▲ (toque e segurado); sem mouse ou teclado                     | ✅          | [Estático] em todas as telas; [Jogado] pelo mapeamento de teclado |
| Persistência em pontos diferentes; saves antigos                               | ✅          | [Teste], [Jogado], [Estático]                                     |
| Assistente não altera progresso                                                | ✅          | [Estático]                                                        |
| Mensagem final intocada                                                        | ✅          | `ending/finalMessage.ts` sem diff                                 |
| Falas aprovadas intocadas                                                      | ✅          | 158/161 idênticas; nenhuma dela mudou                             |
| Teste no aparelho de 5"                                                        | ⏳ pendente | §8                                                                |
| Playthrough humano completo                                                    | ⏳ pendente | §8                                                                |

---

## 10. Veredito de prontidão 1.0

**Apto para 1.0, condicionado a dois passos que esta auditoria não pode fazer:**

1. uma sessão no aparelho de 5" seguindo o §8 (legibilidade, ▲ curto/longo, áudio, sobreposições);
2. um playthrough humano completo a partir de um save novo.

**Justificativa:**

- Não há P0 conhecido.
- Os 7 P1 encontrados (dois que travavam capítulos, um título impossível, uma perda de save, dois textos cortados no caminho principal e um spoiler de lembrete) foram corrigidos. Os que dependem de lógica têm teste que falha sem a correção; os visuais foram conferidos no jogo.
- O que resta em P2 é ritmo de avisos (toasts escondidos ou sobrepostos), sobreposições visuais em telas secundárias e robustez de backup no backend em cenários de falha. Nada disso impede terminar o jogo nem apaga progresso no uso normal.
- As decisões criativas do §7.2 podem ser tomadas antes ou depois da 1.0.

**Recomendação, se houver tempo antes da entrega (feito em 28/12):**

- ~~PACE-3: pausar os toasts sob o cartão de capítulo~~ — feito (§4).
- ~~SAVE-2: girar os backups quando o `saveId` muda~~ — feito (§4).

---

## 11. Arquivos alterados nesta auditoria

**Código**

- `cartography/content.ts`, `cartography/chapters.ts`: `VILLA_VISITED` e `UNESP_VISITED`; "das 40s".
- `anomalies/content.ts`, `anomalies/model.ts`, `scenes/LibraryDungeonScene.ts`: `estatua_vista`; hipótese pendente.
- `titles/rules.ts`: Chef de Lima.
- `state/session.ts`: `newGame` seguro.
- `overworld/ui.ts` e `scenes/ExplorationScene.ts`: toasts esperam o cartão de capítulo (PACE-3).
- `backend/app/saves/store.py` e `backend/tests/test_saves.py`: backups giram na troca de aventura (SAVE-2); `docs/save-system.md`.
- `lich/views.ts`: quebra da dica.
- `rhythm/content.ts`, `rhythm/progress.ts`, `scenes/RhythmScene.ts`: resultados, prévia, classe.
- `scenes/TheatreScene.ts`: cursor da identidade; carta da Madeleine.
- `scenes/TitleScene.ts`: START.
- `scenes/ExplorationScene.ts`: títulos no final, "Agora:", dois diálogos, Babi após o teatro, cartões do teatro, linha rosa, refeição dividida, tolerância do B.
- `catedex/CatedexView.ts`: espaçamento.
- `frontend/src/dev/AiPanel.tsx`: prompt de dev.
- Decisões da autora (28/12): `scenes/UbaTavernaScene.ts` (fala de roupa sem repetir), `scenes/OverworldScene.ts` e `unesp/enchiridion.ts` (pensamento do mural), `titles/titles.ts` (Caçador de Lich), `discoveries/content.ts` (pista do Goethe), `rhythm/venues.ts` (Arrasta-pé), `state/memories.ts`, `babi/content.ts`, `overworld/iceCream.ts`, `unesp/meaning.ts`, `transit/content.ts` (grafia), `scenes/ExplorationScene.ts` e `cartography/content.ts` (porta antes do primeiro fenômeno; pausa sem saída), `scenes/TheatreScene.ts` e `theatre/content.ts` (pausa no julgamento, com saída), `cartography/hypotheses.ts` e `cartography/hypothesisContent.ts` ("Não" na hipótese), `discoveries/content.ts` (fala do músico), `ending/balance.ts` e `scenes/FinalMessageScene.ts` (quebra da pergunta), `transit/ui/*` e `scenes/TransitJourneyScene.ts` (nomes dos botões).
- Decisões da autora (26/12): `scenes/ExplorationScene.ts` e `overworld/ui.ts` (confirmação ao sair com B, dica de pausa); `scenes/CookingScene.ts` e `cooking/content.ts` (dica na barra); `scenes/ImpostorScene.ts` e `impostor/dialogues.ts` ("segure ▲: sair"); `scenes/RhythmScene.ts` e `rhythm/launch.ts` (dança na vitrola ao tentar); `apartment/content.ts` (Bauru).

**Fonte**

- `frontend/game-design/generator/font.py`: "À" e "~". Antes de regenerar, foi conferido que o gerador reproduzia a fonte atual byte a byte.
- `frontend/public/assets/games/fonts/bmo-pixel.{png,xml}`: regenerados.

**Testes**

- `adventure/campaign.test.ts` e `ending/balance.test.ts` (novos); `cartography/hypotheses.test.ts` ("Não").
- `anomalies`, `cartography`, `rhythm`, `save-system` e `titles`: testes adicionados ou atualizados.

**Docs**

- `docs/overworld.md`: B com confirmação e as dicas de pausa.
- `docs/narrative-ending.md` (o fim do Cap. VI segue o código), `docs/theatre.md` (pausa), `docs/cartography.md` (porta, "Não" na hipótese), `docs/affection.md` e `docs/impostor.md` (Lestat), `docs/dialogue-to-write.md` (§6 aprovada; §7 com os textos desta revisão), `docs/discoveries.md`, `docs/transit.md`, `docs/unesp-library.md`, `docs/peruvian-restaurant.md`: os textos novos.
- `docs/dialogue-to-write.md` §6: "do As 40s" → "das 40s". É texto escrito pelo Claude, não uma fala sua.
- Este arquivo.
