/**
 * Dialogue portraits (docs/portraits.md): a 32x32 bust beside the dialogue box for Babi, Luís,
 * BMO and their friends Annie, Vic, Belly and Gi. The art is generated (game-design/generator/portraits.py); each sheet is a strip of
 * frames in the order of its `expressions`.
 *
 * Who speaks comes from the dialogue box's title (the speaker's name); the expression from the
 * line itself, by `EXPRESSION_LINES` (exact text). A line not listed there is `normal`.
 */

export type PortraitWho = 'babi' | 'luis' | 'bmo' | 'annie' | 'vic' | 'belly' | 'gi';

/** Luís has one sheet per outfit; everyone else has one sheet, named after them. */
export type PortraitSheetId =
  Exclude<PortraitWho, 'luis'> | 'luis-finn' | 'luis-russian' | 'luis-louis' | 'luis-shower';

export const PORTRAIT_SIZE = 32;

const BABI_EXPRESSIONS = ['normal', 'feliz', 'sapeca', 'brava', 'carinho', 'nojo'] as const;
const LUIS_EXPRESSIONS = ['normal', 'feliz', 'sem_graca', 'surpreso'] as const;
const BMO_EXPRESSIONS = ['normal', 'feliz', 'surpreso', 'confuso'] as const;
const ANNIE_EXPRESSIONS = ['normal', 'feliz', 'sapeca', 'desconfiada', 'surpresa'] as const;
/** Vic and Belly. */
const FRIEND_EXPRESSIONS = ['normal', 'feliz', 'desconfiada', 'surpresa'] as const;
const GI_EXPRESSIONS = ['normal', 'feliz', 'surpresa', 'brava'] as const;

export type BabiExpression = (typeof BABI_EXPRESSIONS)[number];
export type LuisExpression = (typeof LUIS_EXPRESSIONS)[number];
export type BmoExpression = (typeof BMO_EXPRESSIONS)[number];
export type AnnieExpression = (typeof ANNIE_EXPRESSIONS)[number];
export type FriendExpression = (typeof FRIEND_EXPRESSIONS)[number];
export type GiExpression = (typeof GI_EXPRESSIONS)[number];

export interface PortraitSheet {
  key: string;
  url: string;
  /** Frame order of the PNG strip (must match portraits.py). */
  expressions: readonly string[];
  /** The square behind the bust. */
  tint: number;
}

const sheet = (id: PortraitSheetId, expressions: readonly string[], tint: number) => ({
  key: `portrait-${id}`,
  url: `assets/games/sprites/portraits/${id}.png`,
  expressions,
  tint,
});

export const PORTRAIT_SHEETS: Readonly<Record<PortraitSheetId, PortraitSheet>> = {
  babi: sheet('babi', BABI_EXPRESSIONS, 0xf6dde2),
  'luis-finn': sheet('luis-finn', LUIS_EXPRESSIONS, 0xdaeef8),
  'luis-russian': sheet('luis-russian', LUIS_EXPRESSIONS, 0xdaeef8),
  'luis-louis': sheet('luis-louis', LUIS_EXPRESSIONS, 0xf1dede),
  'luis-shower': sheet('luis-shower', LUIS_EXPRESSIONS, 0xdaeef8),
  bmo: sheet('bmo', BMO_EXPRESSIONS, 0xe2f5ec),
  annie: sheet('annie', ANNIE_EXPRESSIONS, 0xedf3cf),
  vic: sheet('vic', FRIEND_EXPRESSIONS, 0xfbe3c8),
  belly: sheet('belly', FRIEND_EXPRESSIONS, 0xeadff6),
  gi: sheet('gi', GI_EXPRESSIONS, 0xf1e6d8),
};

/** Speaker names (the dialogue box's title) that show a portrait. */
export const PORTRAIT_SPEAKERS: Readonly<Record<string, PortraitWho>> = {
  'Princesa Babi': 'babi',
  Babi: 'babi',
  'Babi (do outro lado)': 'babi',
  Luís: 'luis',
  // Luís's role name inside the Théâtre des Vampires: always the Louis look.
  Louis: 'luis',
  BMO: 'bmo',
  'BMO (alto-falante)': 'bmo',
  Annie: 'annie',
  'Vic (bleeh)': 'vic',
  Belly: 'belly',
  Gi: 'gi',
};

/** Luís's outfit (characters/registry.ts) → his sheet. Anything else: the Finn hood. */
export const LUIS_OUTFIT_SHEETS: Readonly<Record<string, PortraitSheetId>> = {
  finn: 'luis-finn',
  russian: 'luis-russian',
  louis: 'luis-louis',
  shower: 'luis-shower',
};

/**
 * Which face each line gets: the exact text of the line, as it is in the game's content. A line
 * that is not here is `normal` (BMO's lines ending in "!" are `feliz`). To change a face, move
 * the line to another list; to give a new line a face, copy its text here.
 */
export const EXPRESSION_LINES: {
  babi: Partial<Record<BabiExpression, readonly string[]>>;
  luis: Partial<Record<LuisExpression, readonly string[]>>;
  bmo: Partial<Record<BmoExpression, readonly string[]>>;
  annie: Partial<Record<AnnieExpression, readonly string[]>>;
  vic: Partial<Record<FriendExpression, readonly string[]>>;
  belly: Partial<Record<FriendExpression, readonly string[]>>;
  gi: Partial<Record<GiExpression, readonly string[]>>;
} = {
  babi: {
    feliz: [
      'Vamos! Quero ver onde essa aventura vai levar.',
      'Voltou! Vamos continuar?',
      'Adoro dates com você! <3',
      'Date em Roma, nadave?',
      'Ebaaa, depois tem sobremesa :p',
      'Nós podemos ter muitos dates!',
      'Saúde, Lui!',
      'Hoje o funk tá bom, sem aquele house repetitivo tocando.',
      'Guerreiro! Esse lugar é perfeito para um date com você.',
      'Ceviche peruano vai MUDAR SUA VIDA. Beware.',
      'Eu sabia! EU SABIA!',
      'Infelizmente, sou muito boa nisso.',
      'Mds, lindo, muito perspicaz você.',
      'Que guerreirinho inteligente.',
      'Você é perigosamente bom nisso. Gostei.',
      'Obrigada! Ficou muito bom.',
      'Beijo de guerreiro. Aprovado.',
    ],
    carinho: [
      'Não tenho nenhuma missão pra te oferecer hoje. Só queria sua companhia.',
      'Podemos não fazer nada juntos. Acho uma excelente atividade.',
      'Você fica particularmente lindo quando está entusiasmado com alguma coisa.',
      'Você é muito querido, sabia?',
      'Eu podia te beijar por muito tempo...',
      'Você está tão lindo, deixa eu tirar uma foto.',
      'Nossa, que preguicinha. Queria tá juntinho fazendo nada.',
      'Tá tudo bem, não se preocupe, é o efeito do verão europeu.',
      'Aqui foi nosso primeiro beijo, lembra? Depois do jogo da Copa.',
      'Lui, se eu ficar fazendo minhas coisas enquanto você organiza sua vida, eu te atrapalho?',
      'Quer ver Hora de Aventura e ficar de boa? Depois a gente volta a pensar nas outras coisas que existem pra serem pensadas.',
    ],
    sapeca: [
      'Vamos bolar um tabaquinho.',
      'Hmm... mais um?',
      'Você está com uma aparência particularmente beijável hoje.',
      'Você está usando essa roupa por razões estratégicas ou homoeróticas?',
      'O Sirius vai te deixar marquinhas de amor.',
      'Hummm... pressinto que você vai adicionar alguns pedaços de bacon a mais na receita.',
      'Seria muita coincidência se a gente tivesse no mesmo hotel...',
      'Então tar bom guerreiro, às ordens!',
      'Sabia.',
      'Lindo, eu jamais mentiria pra você. Exceto agora, possivelmente.',
      'Inclusive, não confie em mim.',
      'Você está tentando me manipular, lindo?',
      'Não é manipulação. É estratégia.',
      'Vou fazer igual sua mãe na viagem e pedir mil fotos, se prepara.',
    ],
    brava: [
      'Não aguento mais a supervisão do Osvaldo.',
      'Mds, que acusação leviana.',
      'Que deselegante.',
      'Não gostei desse jogo. Vamos jogar de novo.',
      'Exijo uma revisão metodológica.',
      'Isso não possui validade científica.',
      'Percebe-se, lindo. Boa tarde.',
    ],
    nojo: ['Que nojoooo, Luís!'],
  },
  luis: {
    feliz: [
      'Tudo a ver!!!',
      'Acho que lembro mais que você! :D',
      'Hummm, você pode.',
      'Assumo! Sou engenheiro ferroviário agora.',
      'Eu conheço essa!',
      'Eu ia te chamar agora mesmo!',
      'Coloquei bacon extra.',
    ],
    sem_graca: [
      'Ah, eu fico sem graça...',
      'Eu tive poucos dates na vida.',
      'Isso não aconteceu.',
      'A culpa é da tenda.',
      'Não ficou tão bom.',
      'Posso tentar...',
      'Sei lá, ai.',
      'Mentira! Quer dizer... não.',
    ],
    surpreso: [
      'Eu? Eu sou um guerreiro honesto!',
      'Isso é uma conspiração.',
      'Escreveram até a reação da plateia?',
    ],
  },
  bmo: {
    surpreso: [
      'BMO não foi consultado.',
      'BMO protesta.',
      'BMO está ouvindo.',
      'BMO detectou uma irregularidade na música.',
      'BMO encontrou dois elementos.',
      'Classificação: nojento.',
    ],
    confuso: [
      'Estranho.',
      '...',
      'A segunda informação não foi salva corretamente.',
      'Talvez BMO precise atualizar seus drivers.',
      'Então por que parece que alguma coisa está faltando?',
      'Estranho. BMO tinha certeza de que havia uma conexão aqui.',
      'BMO teve a impressão de que alguma coisa mudou na Cartografia.',
      'BMO não sabe exatamente o que deixou de registrar.',
    ],
  },
  annie: {
    feliz: [
      'Luís, queridoo! Vamos rachar um litrão com a Babi!',
      'Bora, gente! Quem perder paga um shot de canelinha.',
      'Uhuul! Eu falei!',
      'Sabia, sabia, sabia!',
      'Arrasou, Luís!',
    ],
    sapeca: ['Luís, queridoo, não adianta me olhar assim.', 'Tá, essa eu deixei vocês ganharem.'],
    desconfiada: ['Hmm, Luís... essa pista tá esquisita, hein?', 'Queridoo, por que essa cara?'],
    surpresa: [
      'Logo eu, gente?!',
      'Que injustiça, eu sou um livro aberto!',
      'Ah não, gente! Revanche!',
    ],
  },
  vic: {
    feliz: [
      'Oi, Luís!',
      'Falei que tava de olho.',
      'Fácil demais.',
      'Mandou bem, primo.',
      'Fumante passiva com orgulho, prima.',
    ],
    desconfiada: [
      'Bora. Hoje ninguém escapa.',
      'Atenção, mesa: tô de olho em todo mundo.',
      'Primo, essa pista não me convenceu.',
      'Hmm. Repete essa aí, primo?',
      'Vocês tão viajando.',
      'A próxima rodada é minha.',
    ],
    surpresa: ['Calma, calma. Eu não fiz nada.', 'Não acredito.'],
  },
  belly: {
    feliz: [
      'Oi, Luís! Vai entrar na aula ou vai ficar aqui fora com a gente?',
      'Hoje eu tô com sorte, sinto.',
      'Isso! Eu sabia!',
      'Leitura perfeita da mesa.',
      'Boa, Luís!',
      // Her talks outside As 40s (unesp/content.ts BELLY_TALKS).
      'Respira. Não é tão grave quanto parece na sua cabeça.',
      'Intervalo de novo aqui fora, né?',
      'Fumante passiva oficial do grupo. Quero meu crachá.',
      'Eu vou ficar ouvindo. Vez ou outra dou um pitaco.',
      'Primo, preciso te contar do meu último rolê em SP.',
      'Tá, eu sei. Eu tô adoro falar de mulher.',
      'A gente se gosta de longe. É uma pira nossa.',
      'Chegou o Carlos Alberto que tava me mandando mensagem',
    ],
    desconfiada: [
      'Prestem atenção, que eu vou prestar.',
      'Luís... que pista foi essa?',
      'Tô achando o Luís muito quietinho.',
      'E aí, primo. Qual foi a de hoje?',
      'Luís. Senta aqui. Vamos conversar.',
      'Primo, você tá pensando demais de novo.',
      'Alguém entendeu alguma coisa do que o George falou?',
      'Oi primo, receba meus abraços de longe.',
      'Não vou mudar. Já é sua identidade.',
    ],
    surpresa: [
      'Gente, não! Juro!',
      'Eu? Sério?',
      'Ai, não acredito.',
      'Me enganaram direitinho.',
      'Não, pera. Você fez o quê?',
      'Ele e o Géllis de novo naquela disputa de ego... Que espetáculo.',
      'Ela voltou dos mortos. Depois de quatro anos!',
    ],
  },
  gi: {
    surpresa: ['Você também curte twenty one pilots?!'],
    feliz: [
      'Então vou te testar. Três perguntas!',
      'Vessel! Você entende.',
      'Isso! The Line, no The Game Awards.',
      'The Craving! Mas ela é linda, tá?',
      'Snap Back! Acertou.',
      'Verdadeiro! São dois.',
      'Falso! Eu nunca faria isso, a Babi passaria mal. Mas ficamos perto!',
      'Carbonara? Se você já tem a receita, agora é só cozinhar!',
    ],
    brava: [
      'Nada disso. O melhor é Vessel.',
      'Não! É The Line, no The Game Awards.',
      'Jamais! A pior é The Craving. Mas ela é linda, tá?',
      'Não! É Snap Back.',
      'Nada disso! Eu nunca faria isso, a Babi passaria mal. Mas ficamos perto!',
    ],
  },
};
