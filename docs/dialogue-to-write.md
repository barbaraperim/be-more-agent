# Falas para a Babi escrever

Um caderno de exercícios: cada item é um momento do jogo que precisa de texto seu. Escreva
embaixo de **Sua versão**, do jeito que você falaria. Quando terminar um bloco, me avise e eu
passo para o código.

Dicas:

- Falas curtas. A tela do BMO é pequena: cerca de 2 linhas por balão. Se precisar de mais,
  quebre em vários balões.
- Onde der para ter várias falas (marcado com _várias_), o jogo sorteia uma por vez. Quanto
  mais, menos repetitivo.
- Pode deixar em branco o que não quiser escrever agora. O texto atual continua.
- Fatos reais são bem-vindos; se uma fala for algo que você realmente disse, marque com
  **[real]**.

---

## 1. Totalmente em branco

Hoje o jogo mostra literalmente "(Fala de Babi a ser escrita.)".

### 1.1 Conversar com a Babi quando ela está acompanhando o Luís _várias_

Quando: os dois estão passeando juntos e o Luís escolhe "Conversar" num lugar sem fala
específica. É a fala mais ouvida do jogo.

Sugestão de clima: as teorias absurdas sobre coisas pequenas, perguntas filosóficas que ela
abandona no meio ("Enfim. Quer comer alguma coisa?"), comentários sobre o lugar.

**Feito** (2026-12-17, em `BABI_COMPANION.lines.talk`, `companions/definitions.ts`):

- "A gente podia jogar um jogo, né?"
- "Vamos bolar um tabaquinho."
- "Não aguento mais a supervisão do Osvaldo."
- "Eu como uma boa histérica..."
- "Quer ver Hora de Aventura e ficar de boa? Depois a gente volta a pensar nas outras coisas que existem pra serem pensadas." **[real]**
- "O Finn tem medo do mar igual você." **[real]**
- "Ninguém nunca fez amigos bebendo leite, né?" **[real]**
- "Nossa, que preguicinha. Queria tá juntinho fazendo nada." **[real]**
- "Meu deus, olhos holográficos. Figurinha rara." **[real]**
- "Tô com fome. Pensei num caldinho." **[real]**
- "Lui, se eu ficar fazendo minhas coisas enquanto você organiza sua vida, eu te atrapalho?" **[real]**

### 1.2 Na Villa Borghese, juntos _várias_

Quando: "Conversar" com a Babi dentro da Villa. (Antes ou depois da missão do vinho; se quiser
falas diferentes para depois, escreva separado.)

**Feito** (2026-12-17, em `DIALOGUE_HOOKS`, `companions/dialogue.ts`):

- Primeira conversa na Villa (o convite): Babi "Date em Roma, nadave?", Luís "Tudo a ver!!!"
- Depois, uma por vez, sorteada:
  - "Seria muita coincidência se a gente tivesse no mesmo hotel..."
  - "Tinha muita fila no Coliseu hoje."
  - "Não pode fotografar a Capela Sistina, sabia?"
  - "Trouxe o vinho que ganhei no cruzeiro e os cigarros chineses para a gente experimentar."

### 1.3 Olhando o Sirius

Quando: "Conversar" com a Babi enquanto o Sirius está perto, no Golden Park.

**Feito** (2026-12-17, hook `sirius_watching` em `companions/dialogue.ts`), uma por vez, sorteada:

- "O Sirius é muito sapeca, cuidado, mas ele só quer brincar."
- "O Sirius vai te deixar marquinhas de amor."
- "Olha o meu gordinho, tá precisando ozempicar igual o seu."

### 1.4 Quando o Luís acha a receita romana (carbonara)

Quando: logo depois de o Luís recuperar a receita de carbonara.

**Feito** (2026-12-17, hook `carbonara_found` em `companions/dialogue.ts`), uma vez, em ordem:

- "Humm... não sou muito fã de macarrão, mas sou sua fã, então se você fizer para mim eu topo..."
- "Hummm... pressinto que você vai adicionar alguns pedaços de bacon a mais na receita."

### 1.5 Conversar com a Babi no Restaurante Peruano _várias_

**Feito** (2026-12-17, `BABI_LINES.talk` em `peru/content.ts`), em rodízio:

- "Ceviche peruano vai MUDAR SUA VIDA. Beware." **[real]**
- "Adoro dates com você! <3"
- "A chaufa está perfeita, né?"
- "Adoro aqui! Tem um de lámen que você precisa experimentar!"

### 1.6 A conversa na mesa do date (Restaurante Peruano)

Quando: os dois sentados na "Mesa especial", a da memória "Visão de um date com o Luís". Pode
ser uma troca curta (você e ele), não precisa ser só ela.

**Feito** (2026-12-17, `DATE_TABLE.talk` em `peru/content.ts`), na primeira conversa na mesa:

- Babi: "Você está tão lindo, deixa eu tirar uma foto."
- Luís: "Ah, eu fico sem graça..."
- Babi: "Vou fazer igual sua mãe na viagem e pedir mil fotos, se prepara."
- Luís: "Hummm, você pode."

### 1.7 Jantar que o Luís cozinhou

Quando: o Luís cozinha um prato e convida "Quer jantar comigo?". Ele diz "Eu que fiz!".
(Quando o prato é a carbonara, já está escrito: ele escolhe "Não ficou tão bom." / "Coloquei
bacon extra." / "…" e você responde "Obrigada! Ficou muito bom.". Esta parte é para os outros
pratos.)

**Feito** (2026-12-17, `SHARED_MEAL` em `cooking/content.ts`):

- **O que a Babi responde** (sorteada): "Na próxima eu cozinho para você, ou peço no iFood :p" /
  "Ebaaa, depois tem sobremesa :p"
- **A frase que fecha o momento** (também depois da carbonara): "Os dois comem..." / "Luís fica
  com indigestão porque esqueceu a lactase." / "Babi pega uma cervejinha pra finalizar." / "Eles
  se abraçam no sofá depois." (esta última só nos apartamentos: no restaurante não tem sofá)

---

## 1.8 Falas adicionais da Babi (2026-12-17, já no jogo)

- **Conversa geral** (`BABI_COMPANION.lines.talk`): "Você está com uma aparência particularmente
  beijável hoje.", "Estou ocupada produzindo conhecimento inútil. Pode ficar aqui comigo.",
  "Tenho uma fofoca de importância geopolítica pra te contar.", "Você tem cinco minutos? Na
  verdade, vou precisar de quarenta.", "Jesus, dai forças pra esse guerreiro. Vocês veem como
  ele está lutando?" **[real]**, "Não fica bravo não, lindo. Sua build é muito boa
  esteticamente.", "Você está usando essa roupa por razões estratégicas ou homoeróticas?",
  "Neurótico obsessivo, coitado."
- **Afetivas, mais raras** (`rareTalk`, cerca de 1 conversa em 8, em qualquer lugar): "Não tenho
  nenhuma missão pra te oferecer hoje. Só queria sua companhia.", "Podemos não fazer nada
  juntos. Acho uma excelente atividade.", "Você fica particularmente lindo quando está
  entusiasmado com alguma coisa.", "Você é muito querido, sabia?"
- **Gatos do Luís** (no apartamento dele, hook `luis_cats`): "Você se recusa a escolher um filho
  favorito. Acho isso muito digno.", "Não perturbe os nenens. Eles estão realizando atividades
  de extrema importância.", "Virgílio possui conhecimentos que estão além da nossa
  compreensão."
- **Luís de vampiro** (hook `vampire_outfit`): "Você está particularmente Louis de Pointe du Lac
  hoje.", "Não acredito que desenvolvi afetos por uma criatura da noite."
- **Goethe** (ao sentar, `GOETHE_NIGHT.babi`): "Goethe nos observando cometer atrocidades contra a
  enologia italiana."
- **Restaurante Peruano**: "Se você não gostar, vou respeitar sua opinião. Mas ela estará
  errada."
- **Biblioteca da UNESP** (hook `unesp_library_talk`): "Cuidado. Algumas pessoas entraram aqui e
  saíram lacanianas.", "Se encontrar um psicanalista hostil, não responda à demanda."

---

## 2. Escritas por mim, genéricas: troque se quiser

Estas já existem, mas fui eu (ou uma IA) que inventei. Risque e reescreva o que não soar como
você.

### 2.1 Babi como companheira

**Revisado** (2026-12-25, `BABI_COMPANION.lines` em `companions/definitions.ts`):

- Aceita passear: "Vamos! Quero ver onde essa aventura vai levar."
- Luís volta para buscá-la: "Voltou! Vamos continuar?"
- Volta para casa: "Até depois, Guerreiro! Vou voltar para casa."
- Espera do lado de fora: "Eu espero aqui fora, tá?"
- Nada para fazer ali: "Vamos procurar algo para fazer juntos por aí."

### 2.2 Babi em casa (Golden Park) _várias_

**Revisado** (2026-12-25, `BABI_TALK` em `babi/content.ts`), em rodízio:

- "Oi, guerreiro Lui! Fica à vontade."
- "Aqui foi nosso primeiro beijo, lembra? Depois do jogo da Copa." **[real]** / Luís: "Acho que
  lembro mais que você! :D"
- "Já escolheu um disco? Hoje está com cara de Cabaret."
- "O Sirius é difícil, mas tá amando a sua atenção."
- "Quer um leite sem lactose com chocolate?"

### 2.3 Babi no UBA

**Revisado** (2026-12-25, `uba/content.ts`):

- Chegada: "Guerreiro Luís! Que surpresa encontrar você por aqui."
- Conversar (rodízio, `BABI_TALK`): "Depois de tantas aventuras, acho que merecemos uma pausa na
  taverna." / "Hoje o funk tá bom, sem aquele house repetitivo tocando." / "Você viu o cartaz do
  Correnteza? Tá rolando eleição do DCE." / "Uma mesa, uma música e uma boa companhia. Não precisa
  de mais nada."
- Pedir bebida: "Dois copos, por favor! Hoje a gente brinda às aventuras."
- Sinuca: "Vamos ver se o guerreiro é bom de mira!"
- Dançar: "Ninguém está olhando... ou todo mundo está. Tanto faz!"
- Fazer companhia: "Às vezes é bom só ficar perto, sem pressa nenhuma."

### 2.4 Babi no Restaurante Peruano

**Revisado** (2026-12-26, `peru/content.ts`):

- Chegada: "Guerreiro! Esse lugar é perfeito para um date com você."
- Convite: "Vamos sentar? Aquela mesa com flores é perfeita."

---

## 3. Novos momentos da narrativa

Momentos que vieram da [narrative-bible.md](narrative-bible.md); todos já estão no jogo.

### 3.1 Primeiro encontro com a Babi depois do Projeto Cartografia (Capítulo I)

**Feito** (2026-12-17, `PROLOGUE.babiLine` em `cartography/content.ts`): a ligação agora é "Oi, Lui! Quer vir em casa? Quero te mostrar uma coisa,
comprei lençóis novos, ou talvez seja outra coisa...". Na chegada continua o BMO e a sua fala
**[real]** "Hmmm, não gosto muito de fenomenologia, mas gosto de classificar!".

### 3.2 Depois do "Tá tudo bem" (missão "Consumir com cautela")

Quando: o Luís passou mal, você disse "Que nojoooo, Luís!" e "Tá tudo bem". O que mais você
disse, ou diria? (No jogo: `WINE_STAND.babiOk` em `cartography/stories.ts`; hoje só tem "Tá tudo
bem.")

**Feito** (2026-12-17, `stories.ts`): "Tá tudo bem, não se preocupe, é o efeito do verão europeu."
e o convite agora é "O parque está fechando, vamos sentar ali perto da estátua do Goethe."

### 3.3 No Goethe

**Revisado** (2026-12-26, `GOETHE_NIGHT` em `cartography/stories.ts`), aprovado como estava:
narração "Eles conversam sobre tudo e sobre nada." / "A Villa fica quieta. A música, não." e o
BMO "BMO não vai registrar a conversa." / "Algumas coisas BMO só guarda."

### 3.4 Mensagem final

Fica em [narrative-ending.md](narrative-ending.md), num lugar só seu.

### 3.5 Falas de ficção nas cenas novas

**Revisado** (2026-12-26, `cartography/stories.ts`): todas aprovadas como estavam. Moço da tenda
(sozinho, a noite, "Hoje com moderação, guerreiro?" e respostas), a música brasileira, o BMO
tentando identificar a música, as opções de brinde e "Saúde, Lui!", "Um tempo e alguns copos
depois…", "(O Guerreiro Luís precisou de um momento com um arbusto.)", as reações do Luís, o BMO
"Classificação: nojento." e o "Sabia." dos 67%.

---

## 4. Escolhas do Luís (agência expressiva)

Momentos em que o jogador escolhe como o Luís responde (veja [expression.md](expression.md)).
Tudo foi escrito por mim, em `frontend/src/features/games/expression/content.ts`, exceto a troca
**[real]** "Eu tive poucos dates na vida." / "Nós podemos ter muitos dates!". Reescreva o que
não soar como você.

### 4.1 Suas reações em "Puxar assunto"

**Revisado** (2026-12-26, `BABI_MOMENTS` e `BABI_TOPICS` em `expression/content.ts`): todas
aprovadas como estavam, exceto em "Preciso da sua opinião." → "Esquece, já decidi.", que agora é
"Então tar bom guerreiro, às ordens!" (o "tar" é de propósito).

### 4.2 Conversa no sofá do Golden Park

**Revisado** (2026-12-26, `sofa_conversa` em `expression/content.ts`): aprovado,
com a opção "Sobre psicanálise." trocada por "Sobre psicologia!" (a resposta continua "Você vai se
arrepender de ter perguntado." / "Senta que lá vem Skinner.").

### 4.3 Amigos reais

**Revisado** (2026-12-26, `REACTIONS` em `impostor/dialogues.ts`): as reações de Annie, Vic e
Belly em O Impostor do UBA foram aprovadas, com duas mudanças:

- Annie, começo da rodada: "Bora, gente! Quem perder paga um shot de canelinha."
- Vic chama o Luís de "primo": "Primo, essa pista não me convenceu.", "Hmm. Repete essa aí,
  primo?", "Mandou bem, primo."

A fala da Annie no pátio do UBA ("Luís, queridoo! Vamos rachar um litrão com a Babi!") já era sua.

---

## 5. Beijos e deitar juntinhos

**Revisado** (2026-12-26, `affection/content.ts`, veja [affection.md](affection.md)): todas
aprovadas como estavam.

- **Beijar a Babi** (menu dela, em qualquer lugar): narração "Luís dá um beijo na Babi." e uma
  resposta sua, em rodízio: "Hmm... mais um?" / "Eu podia te beijar por muito tempo..." (sua) /
  "Beijo de guerreiro. Aprovado."
- **Deitar juntinhos** (nos dois apartamentos): "Deitar juntinhos" em "Fazer algo juntos" e
  "Deitar com a Babi" na cama; "Os dois deitam juntinhos."; o menu "Beijar" / "Cochilar juntos" /
  "Levantar"; no cochilo, "Um cochilo juntinhos. Ninguém tem pressa."
- **Beijar o Lestat** (UBA, com o Luís de vampiro): "Luís dá um beijo no Lestat." e uma
  resposta dele: "Mon Dieu. Dois séculos esperando por isso, Louis." / "Que ousadia, mon cher.
  Gostei. Muito." / "Isso vai para as minhas memórias. Capítulo inteiro, com ilustrações."

---

## 6. Lembretes do BMO e amigas na Rede de Afetos

**Revisado** (2026-12-28): todas aprovadas como estavam (escritas por mim em 2026-12-26).

- **Lembretes do BMO** (uma vez por interferência, só apontando o lugar; `reminderElsewhere` em
  `anomalies/content.ts`):
  - Música no toca-discos: "BMO está com vontade de ouvir música." / "Que tal tocar um disco na
    casa da Princesa Babi?"
  - Fotos de Roma: "BMO estava pensando em Roma." / "Que tal rever as fotos da viagem em
    Memórias?"
  - Livro de pedra: "BMO ficou pensando na estátua quebrada do Arquivo proibido." / "Ela
    segurava alguma coisa, não segurava?"
- **Amigas na Rede de Afetos** (`NODES` em `cartography/content.ts`; aparecem na primeira
  conversa do Luís com cada uma; a ligação se chama "Uma amizade"):
  - Gi: "Amiga da Princesa Babi. Divide o apartamento com ela e ama twenty one pilots." / BMO:
    "A Siena é dela." / "BMO acha que a Siena discorda."
  - Annie: "Amiga da Princesa Babi. Sempre chama para rachar um litrão." / BMO: "Rachar:
    dividir em partes iguais." / "BMO anotou."
  - Vic: "Amiga do Guerreiro Luís, das conversas na frente das 40s. Chama ele de primo." /
    BMO: "Primo não é parente." / "BMO verificou."
  - Belly: "Amiga do Guerreiro Luís, das conversas na frente das 40s." / BMO: "Fica aqui fora
    com a gente." / "BMO não vai contar para ninguém."
- **Beijar o Lestat no teatro:** as mesmas falas aprovadas da seção 5, com o menu "Beijar" /
  "Até mais" depois de cada conversa com ele.

---

## 7. Revisão final (2026-12-28)

Textos da revisão final do jogo ([final-game-qa.md](final-game-qa.md)), todos aprovados:

- **Sair com B no mapa:** "Sair da aventura?" com "Continuar" / "Sair".
- **Dicas de pausa:** "segure ▲: pausa" (mapa e cozinha) e "segure ▲: sair" (Impostor).
- **Pausa no julgamento do teatro:** "Voltar ao menu principal" pergunta "Sair do julgamento?"
  ("Continuar" / "Sair").
- **Ritmo:** "Desafios concluídos: …" quando vários terminam juntos; o desafio "Pé de valsa"
  do UBA agora se chama "Arrasta-pé".
- **Hipóteses:** "Ouvir o BMO" / "Agora não" / "Não" (o "Não" para de oferecer aquela hipótese).
- **Porta antes do primeiro fenômeno** (BMO): "Espera! BMO quer procurar um rastro aqui no
  apartamento primeiro."
- **Título Caçador de Lich** (BMO): "O Lich era assustador. BMO tremeu. Luís não."
- **Pista do Goethe** (BMO): "O guerreiro agora possui conhecimentos que não possuía quando
  esteve na Villa pela última vez."
- **Músico do UBA:** "Ele só conversa com quem chega vestido para a ocasião." (o Lestat fica
  sempre no UBA).
- **Céu da varanda:** "Um céu azul de Bauru. Raro e precioso. Vale a foto."
