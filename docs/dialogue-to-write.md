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

| Momento                  | Texto atual                                          | Sua versão |
| ------------------------ | ---------------------------------------------------- | ---------- |
| Aceita passear           | "Vamos! Quero ver onde essa aventura vai nos levar." |            |
| Luís volta para buscá-la | "Voltou! Vamos continuar?"                           |            |
| Volta para casa          | "Até depois, Guerreiro! Vou voltar para casa."       |            |
| Espera do lado de fora   | "Eu espero aqui fora, tá?"                           |            |
| Nada para fazer ali      | "Vamos procurar algo para fazer juntos por aí."      |            |

### 2.2 Babi em casa (Golden Park) _várias_

- "Oi, guerreiro! Fica à vontade, a casa é sua também."
- "Aqui foi nosso primeiro beijo, lembra? Depois do jogo da Copa." (sua, 2026-12-17)
- "Já escolheu um disco? Hoje está com cara de Cabaret."
- "O Sirius finge que não liga, mas ele gosta de você."
- "Quer café? Sempre tem café."

Sua versão:

-

### 2.3 Babi no UBA

- Chegada: "Guerreiro Luís! Que surpresa encontrar você por aqui."
- Conversar (várias): "Depois de tantas aventuras, acho que merecemos uma pausa na taverna." /
  "Esse lugar é barulhento do jeito certo." / "Você viu o cartaz do gato preto? Quase fui
  procurar ele." / "Uma mesa, uma música e uma boa companhia. Não precisa de mais nada."
- Pedir bebida: "Dois copos, por favor! Hoje a gente brinda às aventuras."
- Sinuca: "Vamos ver se o guerreiro é bom de mira!"
- Dançar: "Ninguém está olhando... ou todo mundo está. Tanto faz!"
- Fazer companhia: "Às vezes é bom só ficar perto, sem pressa nenhuma."

Sua versão:

-

### 2.4 Babi no Restaurante Peruano

- Chegada: "Guerreiro! Que bom que você veio."
- Convite: "Vamos sentar? Aquela mesa com flores é perfeita."

Sua versão:

-

---

## 3. Novos momentos da narrativa

Ainda não existem no jogo; vêm da [narrative-bible.md](narrative-bible.md).

### 3.1 Primeiro encontro com a Babi depois do Projeto Cartografia (Capítulo I)

**Já no jogo, provisório:** quando ela liga para o Luís, diz "Oi, Lui! Passa aqui no Golden
Park? Quero te mostrar uma coisa." (`PROLOGUE.babiLine` em
`frontend/src/features/games/cartography/content.ts`). Troque pela sua versão.

**Feito** (2026-12-17): a ligação agora é "Oi, Lui! Quer vir em casa? Quero te mostrar uma coisa,
comprei lençóis novos, ou talvez seja outra coisa...". Na chegada continua o BMO e a sua fala
**[real]** "Hmmm, não gosto muito de fenomenologia, mas gosto de classificar!".

Quando: o Luís chega ao Golden Park e conta (ou o BMO conta) sobre o projeto. É a primeira vez
que ela aparece na história. Ela é pesquisadora também: como reage à ideia de "fenômenos não
classificados"? Concorda, discorda, tem uma teoria?

Sua versão (pode ser uma troca entre Babi, BMO e Luís):

-

### 3.2 Depois do "Tá tudo bem" (missão "Consumir com cautela")

Quando: o Luís passou mal, você disse "Que nojoooo, Luís!" e "Tá tudo bem". O que mais você
disse, ou diria? (No jogo: `WINE_STAND.babiOk` em `cartography/stories.ts`; hoje só tem "Tá tudo
bem.")

**Feito** (2026-12-17, `stories.ts`): "Tá tudo bem, não se preocupe, é o efeito do verão europeu."
e o convite agora é "O parque está fechando, vamos sentar ali perto da estátua do Goethe."

### 3.3 No Goethe

Quando: os dois sentados no monumento, tocando "Lover, You Should've Come Over". Uma fala sua
ou uma linha de narração, antes da memória aparecer. (No jogo: `GOETHE_NIGHT.narration`; hoje
"Eles conversam sobre tudo e sobre nada." / "A Villa fica quieta. A música, não.")

Sua versão:

-

### 3.4 Mensagem final

Fica em [narrative-ending.md](narrative-ending.md), num lugar só seu.

### 3.5 Falas de ficção nas cenas novas (troque se quiser)

Escritas por mim em volta das suas histórias, todas em `cartography/stories.ts`:

- O moço da tenda: "Vinho da casa. A casa é aquela tenda.", "…Brasiliani? Conosco questa!",
  "Bravo! O guerreiro sabe!", e depois da noite "Hoje com moderação, guerreiro?".
- Você no brinde: "Saúde, Lui!".
- Você depois dos 67%: "Sabia.".
- A narração do incidente: "(O Guerreiro Luís precisou de um momento com um arbusto.)".

---

## 4. Escolhas do Luís (agência expressiva)

Momentos em que o jogador escolhe como o Luís responde (veja [expression.md](expression.md)).
Tudo foi escrito por mim, em `frontend/src/features/games/expression/content.ts`, exceto a troca
**[real]** "Eu tive poucos dates na vida." / "Nós podemos ter muitos dates!". Reescreva o que
não soar como você.

### 4.1 Suas reações em "Puxar assunto"

Quando: o Luís puxa assunto com você (teoria, psicologia absurda, opinião, algo estranho, "o que
a gente faz agora?", assuntos na Villa). Hoje as respostas brincam com a sua voz conhecida
("quarenta sessões", "marquinhas de amor", "excelente atividade"), mas não são falas suas.

Sua versão:

-

### 4.2 Conversa no sofá do Golden Park

Quando: os dois sentados no sofá, "Conversar". Opções: "Sobre esse disco.", "Sobre o Sirius.",
"Sobre psicanálise." e "(Ficar em silêncio)". É aqui que podem entrar os temas da bíblia
(psicanálise, fofoca, professores), com falas genéricas, sem nomes reais.

Sua versão:

-

### 4.3 Amigos reais

A Annie e outros amigos não ganharam reações novas: o que eles responderiam ao Luís deve vir de
você (ou deles).

Sua versão:

-
