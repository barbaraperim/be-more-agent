import type { Rng } from './rng';
import { must, type NpcId, type PlayerId } from './types';

/**
 * Every line of O Impostor do UBA. Babi's reactions are the owner's, word for word
 * (docs/impostor.md); the students' are in the voice of their tavern lines (uba/content.ts);
 * Lestat's are original, in his tavern voice. Annie, Vic and Belly are real friends: their
 * lines are about the game only (no memories), reviewed by the owner (2026-12-26).
 */

/** In the dialogue box. */
export const PLAYER_NAMES: Readonly<Record<PlayerId, string>> = {
  luis: 'Luís',
  babi: 'Princesa Babi',
  psicologia: 'Estudante de Psicologia',
  filosofia: 'Estudante de Filosofia',
  vampiro: 'Fã de Vampiros',
  annie: 'Annie',
  vic: 'Vic (bleeh)',
  belly: 'Belly',
  lestat: 'Lestat de Lioncourt',
};

/** Next to each seat, on the table (short: the 5" screen). */
export const SEAT_LABELS: Readonly<Record<PlayerId, string>> = {
  luis: 'Luís',
  babi: 'Babi',
  psicologia: 'Psico',
  filosofia: 'Filô',
  vampiro: 'Vamp',
  annie: 'Annie',
  vic: 'Vic',
  belly: 'Belly',
  lestat: 'Lestat',
};

export const IMPOSTOR_INTRO = {
  /** Babi, the first time at the table (said with Luís's question between). */
  invite: 'Lindo oi. Senta aqui, estamos precisando de mais uma pessoa.',
  luisAsks: 'O que vocês estão jogando?',
  explains: [
    'Um jogo de confiança, manipulação e leitura do comportamento humano. Muito saudável para as relações interpessoais.',
    'Inclusive, não confie em mim.',
  ],
  /** Coming back to the table later. */
  again: 'Mais uma partida, lindo? A mesa sentiu sua falta.',
  options: { play: 'Quero jogar', rules: 'Como funciona?', later: 'Agora não' },
  later: 'Tá bom. A mesa fica aqui. A desconfiança também.',
  rules: [
    'Cinco jogadores. Quatro recebem a mesma palavra secreta.',
    'Um é o impostor: não sabe a palavra e precisa fingir que sabe.',
    'Cada um dá uma pista, em duas voltas. Sem falar a palavra, né.',
    'Depois todo mundo vota em quem acha que é o impostor. Empate: seu voto desempata.',
    'Se pegarem o impostor, ele ainda chuta a palavra. Se acertar, rouba a vitória.',
    'São três rodadas. Ganhe duas e eu admito que você é bom. Talvez.',
  ],
} as const;

export const IMPOSTOR_TEXT = {
  title: 'O Impostor do UBA',
  round: (n: number, total: number) => `Rodada ${n}/${total}`,
  score: (wins: number) => `Luís ${wins}`,
  /** Who is at the table this match (the guests change every match). */
  table: (names: readonly string[]) =>
    `Na mesa hoje: ${names.slice(0, -1).join(', ')} e ${names[names.length - 1] ?? ''}.`,
  /** The private card. */
  card: {
    hint: 'Só você vê esta carta.',
    investigator: 'Você é INVESTIGADOR',
    word: (w: string) => `Palavra: ${w}`,
    impostor: 'Você é o IMPOSTOR',
    impostorHint: 'Ouça as pistas. Finja que sabe.',
    shortInvestigator: (w: string) => `Palavra: ${w}`,
    shortImpostor: 'Você: impostor',
  },
  continueHint: 'A: continuar',
  /** START (a long press of the triangle) opens "Sair da partida?". */
  quitHint: 'segure ▲: sair',
  pass: (n: number) => (n === 1 ? 'Primeira volta de pistas' : 'Segunda volta de pistas'),
  yourClue: 'Sua pista',
  yourTurn: 'Sua vez de dar uma pista.',
  vote: {
    title: 'Quem é o impostor?',
    hint: 'Direcional: escolher  A: votar',
    confirm: (name: string) => `Votar em ${name}?`,
    yes: 'Votar',
    no: 'Voltar',
    counting: 'Os votos estão na mesa...',
    count: (name: string, n: number) => `${name}: ${n} ${n === 1 ? 'voto' : 'votos'}`,
  },
  reveal: {
    tie: 'Empate! A mesa não chegou a um acordo.',
    tieBroken: 'Empate! O voto do Luís desempata.',
    accused: (name: string) => `${name} foi acusado(a)!`,
    drum: 'E o impostor era...',
    was: (name: string) => `${name}!`,
    caught: 'Pego! Mas ainda tem uma última chance.',
    escaped: 'O impostor escapou.',
    word: (w: string) => `A palavra era: ${w}`,
  },
  lastGuess: {
    title: 'Qual era a palavra?',
    luis: 'Última chance: qual era a palavra?',
    npc: (name: string, w: string) => `${name} chuta: "${w}".`,
    right: 'Acertou! O impostor rouba a vitória.',
    wrong: 'Errou! Os investigadores vencem.',
  },
  result: {
    luisWon: 'Luís venceu a rodada!',
    luisLost: 'Luís perdeu a rodada.',
    impostorWon: 'Vitória do impostor.',
    investigatorsWon: 'Vitória dos investigadores.',
    match: (wins: number, total: number) => `Luís venceu ${wins} de ${total} rodadas.`,
    matchWon: 'Missão: vencer 2 de 3. Concluída!',
    matchLost: 'Faltou pouco. Precisa vencer 2 de 3.',
    again: 'Jogar de novo',
    leave: 'Levantar da mesa',
  },
  reward: {
    item: 'Item recebido!',
    achievement: 'Novo título!',
  },
  quit: {
    title: 'Sair da partida?',
    hint: 'A partida não será salva.',
    stay: 'Continuar jogando',
    leave: 'Sair',
  },
  /** The table, when Babi is not at the UBA (after the chapter). */
  waiting: 'As cartas já estão embaralhadas. A mesa espera a Princesa Babi para jogar.',
  tableLabel: 'Jogar O Impostor',
} as const;

/** Luís, when the table accuses him. */
export const LUIS_LINES = {
  accused: [
    'Eu? Eu sou um guerreiro honesto!',
    'Isso é uma conspiração.',
    'Mentira! Quer dizer... não.',
  ],
} as const;

export type ReactionKind = 'roundStart' | 'suspectLuis' | 'accused' | 'win' | 'lose' | 'luisWins';

export const REACTIONS: Readonly<Record<NpcId, Readonly<Record<ReactionKind, readonly string[]>>>> =
  {
    babi: {
      roundStart: [
        'Lindo, eu jamais mentiria pra você. Exceto agora, possivelmente.',
        'Não confunda meus afetos por você com uma disposição a perder.',
        'Boa sorte, guerreiro. Você vai precisar.',
      ],
      suspectLuis: [
        'Interessante essa sua escolha de palavras...',
        'Você está tentando me manipular, lindo?',
        'Estou observando seu comportamento.',
        'Não utilize informações privilegiadas da nossa relação.',
      ],
      accused: [
        'Você acredita mesmo nisso ou está tentando me desestabilizar?',
        'Mds, que acusação leviana.',
        'Não é manipulação. É estratégia.',
        'Que deselegante.',
      ],
      win: [
        'Eu sabia! EU SABIA!',
        'Não estou competitiva. Estou comprometida com a excelência.',
        'Infelizmente, sou muito boa nisso.',
      ],
      lose: [
        'Não gostei desse jogo. Vamos jogar de novo.',
        'Exijo uma revisão metodológica.',
        'Isso não possui validade científica.',
        'Percebe-se, lindo. Boa tarde.',
      ],
      luisWins: [
        'Mds, lindo, muito perspicaz você.',
        'Que guerreirinho inteligente.',
        'Você é perigosamente bom nisso. Gostei.',
      ],
    },
    psicologia: {
      roundStart: [
        'Vou observar a dinâmica do grupo. Puramente acadêmico.',
        'Ninguém mente pra uma estudante de psicologia. Tentam, né.',
      ],
      suspectLuis: [
        'Você hesitou antes de falar. Anotado.',
        'Por que essa palavra e não outra? Pensa nisso.',
      ],
      accused: ['Isso aí é projeção, viu?', 'Vou levar essa acusação pra minha análise.'],
      win: ['A escuta nunca falha.', 'Dinâmica de grupo, gente. Estudem.'],
      lose: ['Resistência. Clássico.', 'Vou precisar elaborar essa derrota.'],
      luisWins: ['Bela leitura, Luís. Quer fazer estágio comigo?'],
    },
    filosofia: {
      roundStart: [
        'Mas o que é uma palavra, afinal?',
        'No fundo, somos todos um pouco impostores.',
      ],
      suspectLuis: ['Sua pista tem algo de... sofista.', 'Sócrates desconfiaria de você.'],
      accused: ['Acusar é fácil. Provar é que são elas.', 'Eu só disse o que a palavra me disse.'],
      win: ['A verdade aparece. Quase sempre.', 'Dialética pura, meus amigos.'],
      lose: ['Nada é certo. Nem este jogo.', 'Perder também é uma forma de saber.'],
      luisWins: ['Bela maiêutica, Luís.'],
    },
    vampiro: {
      roundStart: ['Que comece o jogo... muahaha.', 'A noite é jovem e eu sou imortal.'],
      suspectLuis: ['Sinto cheiro de mentira... ou é alho?', 'Você está pálido, Luís. Suspeito.'],
      accused: ['Eu? Eu nem tenho reflexo pra mentir!', 'Que golpe baixo, mortal.'],
      win: ['A eternidade me ensinou a desconfiar.', 'Lestat ficaria orgulhoso.'],
      lose: ['Vou voltar pro meu caixão.', 'Que noite trágica.'],
      luisWins: ['Até um imortal se impressiona às vezes.'],
    },
    annie: {
      roundStart: [
        'Bora, gente! Quem perder paga um shot de canelinha.',
        'Luís, queridoo, não adianta me olhar assim.',
      ],
      suspectLuis: ['Hmm, Luís... essa pista tá esquisita, hein?', 'Queridoo, por que essa cara?'],
      accused: ['Logo eu, gente?!', 'Que injustiça, eu sou um livro aberto!'],
      win: ['Uhuul! Eu falei!', 'Sabia, sabia, sabia!'],
      lose: ['Ah não, gente! Revanche!', 'Tá, essa eu deixei vocês ganharem.'],
      luisWins: ['Arrasou, Luís!'],
    },
    vic: {
      roundStart: ['Bora. Hoje ninguém escapa.', 'Atenção, mesa: tô de olho em todo mundo.'],
      suspectLuis: ['Primo, essa pista não me convenceu.', 'Hmm. Repete essa aí, primo?'],
      accused: ['Calma, calma. Eu não fiz nada.', 'Vocês tão viajando.'],
      win: ['Falei que tava de olho.', 'Fácil demais.'],
      lose: ['Não acredito.', 'A próxima rodada é minha.'],
      luisWins: ['Mandou bem, primo.'],
    },
    belly: {
      roundStart: ['Hoje eu tô com sorte, sinto.', 'Prestem atenção, que eu vou prestar.'],
      suspectLuis: ['Luís... que pista foi essa?', 'Tô achando o Luís muito quietinho.'],
      accused: ['Gente, não! Juro!', 'Eu? Sério?'],
      win: ['Isso! Eu sabia!', 'Leitura perfeita da mesa.'],
      lose: ['Ai, não acredito.', 'Me enganaram direitinho.'],
      luisWins: ['Boa, Luís!'],
    },
    lestat: {
      roundStart: [
        'Um jogo de máscaras. Finalmente algo digno de mim.',
        'Mentir é uma arte. E eu sou um artista.',
      ],
      suspectLuis: [
        'Meu caro, até um vampiro recém-criado mente melhor que isso.',
        'Essa pista cheira a medo. E eu conheço bem o cheiro.',
      ],
      accused: ['Eu? Que ultraje delicioso.', 'Acusar Lestat de Lioncourt? Que audácia. Adorei.'],
      win: ['Dois séculos de prática, mortais.', 'Aplausos são bem-vindos.'],
      lose: ['Uma derrota trágica. Vou escrever sobre ela.', 'Isso não entra nas minhas memórias.'],
      luisWins: ['Bravo, meu irmão de sangue. Bravo.'],
    },
  };

/**
 * Picks reaction lines without repeating one until the character has said all of that kind
 * (a shuffled bag per character and kind).
 */
export class LinePicker {
  private readonly bags = new Map<string, string[]>();

  constructor(private readonly rng: Rng) {}

  pick(npc: NpcId, kind: ReactionKind): string {
    const key = `${npc}:${kind}`;
    let bag = this.bags.get(key);
    if (!bag || bag.length === 0) {
      bag = this.rng.shuffle(REACTIONS[npc][kind]);
      this.bags.set(key, bag);
    }
    return must(bag.pop(), key);
  }
}
