import type { TiledMapAsset } from '../core/tiled';
import type { AchievementId } from '../state/save';

/**
 * Warrior Luís's apartment: assets and every line of text. Dialogue is Brazilian Portuguese.
 * Pure data and helpers (no Phaser), unit-tested in apartment.test.ts.
 */
export const APARTMENT_MAP_ID = 'luis_apartment_interior';

export const APARTMENT_MAP: TiledMapAsset = {
  key: 'luis-apartment-map',
  url: `assets/games/tilemaps/${APARTMENT_MAP_ID}.json`,
  tilesets: [
    {
      name: 'interior-tiles',
      key: 'interior-tiles',
      url: 'assets/games/tilesets/interior-tiles.png',
    },
  ],
};

const SPRITES = 'assets/games/sprites/apartment';

/** Frame order matches game-design/generator/apartment_fx.py. */
export const FX_FRAMES = [
  'washer0',
  'washer1',
  'washer2',
  'washer3',
  'kibble',
  'heart',
  'note1',
  'note2',
  'z',
  'bubble',
  'sparkle',
  'drop',
  'steam',
  'plate',
  'wine_glass',
  'water_glass',
  'pan',
  'sun',
  'moon',
  'star',
] as const;
export type FxFrame = (typeof FX_FRAMES)[number];

export const TV_FRAMES = [
  'vampire0',
  'vampire1',
  'adventure0',
  'adventure1',
  'music0',
  'music1',
  'static',
  'off',
] as const;
export type TvFrame = (typeof TV_FRAMES)[number];

export const APARTMENT_SHEETS = {
  fx: { key: 'apt-fx', url: `${SPRITES}/fx.png`, frameWidth: 16, frameHeight: 16 },
  tv: { key: 'apt-tv', url: `${SPRITES}/tv.png`, frameWidth: 48, frameHeight: 32 },
  fridge: {
    key: 'apt-fridge',
    url: `${SPRITES}/fridge-items.png`,
    frameWidth: 16,
    frameHeight: 16,
  },
} as const;
/** Luís's sleeping bag, with his face in the hood (cast.py draws it). */
export const SLEEPING_BAG = {
  key: 'luis-sleeping-bag',
  url: 'assets/games/sprites/characters/luis/sleeping-bag.png',
};

export const MIRROR_FRAME = {
  key: 'apt-mirror-frame',
  url: `${SPRITES}/mirror-frame.png`,
  size: 144,
  hole: 112,
};

export function fxFrame(name: FxFrame): number {
  return FX_FRAMES.indexOf(name);
}

export function tvFrame(name: TvFrame): number {
  return TV_FRAMES.indexOf(name);
}

/**
 * Personal media lives outside version control (see frontend/public/personal/README.md).
 * Missing files are fine: the game shows a placeholder.
 */
export const PERSONAL_MEDIA = {
  mirrorPhoto: 'personal/memories/mirror-photo.jpg',
  /** Luís singing "All Gummed Up Inside" (the guitar, and the shower). */
  luisSong: 'personal/memories/all-gummed-up-inside.mp3',
  klimtFan: 'personal/memories/klimt-fan.jpg',
  cabaretVinyl: 'personal/memories/cabaret-vinyl.jpg',
  /** Optional, only if you own it and may use it: played by the record player for Cabaret. */
  cabaretAudio: 'personal/music/cabaret.mp3',
} as const;

// --- memories & achievements ------------------------------------------------------------

// Memories live in state/memories.ts (shared with the world map and the future Rede de Afetos).
export { MEMORIES, type MemoryDefinition } from '../state/memories';

export const ACHIEVEMENTS: Readonly<Record<AchievementId, string>> = {
  litter_box_guardian: 'Guardião da Caixa de Areia',
  dish_warrior: 'Guerreiro das tarefas domésticas',
  litter_boxes_guardian: 'Guardião das Caixas de Areia',
};

// --- outfit-dependent lines ---------------------------------------------------------------

export function mirrorGreeting(isVampire: boolean): string {
  return isVampire ? 'Estranho... não consigo ver meu reflexo.' : 'Pronto para mais uma aventura!';
}

export const MIRROR_VAMPIRE_EPILOGUE = 'Até um vampiro encontra seu reflexo em certas companhias.';
export const MIRROR_PLACEHOLDER =
  'O espelho está embaçado... (Coloque a foto em personal/memories/mirror-photo.jpg.)';

// --- television ---------------------------------------------------------------------------

export const TV_PROGRAM_IDS = ['vampire', 'adventure', 'music'] as const;
export type TvProgramId = (typeof TV_PROGRAM_IDS)[number];

export interface TvProgram {
  menu: string;
  title: string;
  frames: readonly [TvFrame, TvFrame];
  /** Colour of the light the screen throws into the room. */
  glow: number;
  lines: readonly string[];
}

export const TV_PROGRAMS: Readonly<Record<TvProgramId, TvProgram>> = {
  vampire: {
    menu: 'Assistir Entrevista com o Vampiro',
    title: 'Entrevista com o Vampiro',
    frames: ['vampire0', 'vampire1'],
    glow: 0x6b5bd6,
    lines: [
      'Um vampiro elegante reclama da eternidade por duas horas. Que drama!',
      'Luís toma nota de dicas de moda vampírica.',
    ],
  },
  adventure: {
    menu: 'Assistir Hora de Aventura',
    title: 'Hora de Aventura',
    frames: ['adventure0', 'adventure1'],
    glow: 0x7fd36b,
    lines: [
      'Hora de aventura! Luís cantarola a abertura sem errar uma nota.',
      'Um episódio sobre amizade. Luís finge que entrou um cisco no olho.',
    ],
  },
  music: {
    menu: 'Assistir videoclipes',
    title: 'Videoclipes',
    frames: ['music0', 'music1'],
    glow: 0xf08cc0,
    lines: [
      'Luís dança sozinho na sala. Os gatos fingem que não viram.',
      'Um videoclipe dos anos 2000. Luís sabe a coreografia inteira.',
    ],
  },
};

/**
 * The song of the music videos channel: the owner's local file (personal/music/, git-ignored).
 * It plays while the TV stays on "Videoclipes" and only there. Without the file, the channel
 * works as before (no music).
 */
export const TV_MUSIC_SONG = {
  url: 'personal/music/eu-acho-que-te-amo.mp3',
  title: 'Eu Acho Que Te Amo e Que Passei dos Limites',
  artist: 'Baby Internet',
} as const;

export const TV_VAMPIRE_EXCLUSIVE = 'Finalmente, uma programação culturalmente relevante.';
export const TV_OFF_LINE = 'A tela apaga com um clique satisfatório.';
/** Hook for the future shared TV scene with Babi on the sofa. */
export const TV_SHARED_LINE =
  'Babi encosta a cabeça no ombro de Luís. Ninguém presta atenção no filme.';

/**
 * The first time Luís and Babi watch Hora de Aventura together on the sofa: who would each of
 * them be? Plays once (save: `npcs.babi.conversations`) and unlocks her Rainha Gelada outfit.
 */
export const TV_ADVENTURE_TALK = {
  npcId: 'babi',
  conversationId: 'tv_adventure_talk',
  lines: [
    { speaker: 'Princesa Babi', text: 'Que personagem de Hora de Aventura você é?' },
    { speaker: 'Luís', text: 'Eu sou o Finn, me identifico muito com ele.' },
    { speaker: 'Princesa Babi', text: 'Aff, ele quer ser o protagonista! XD' },
    { speaker: 'Princesa Babi', text: 'E ainda por cima... LOIRO.' },
    { speaker: 'Luís', text: 'KKKKKKK você seria quem?' },
    { speaker: 'Princesa Babi', text: 'Promete não me julgar?' },
    { speaker: 'Luís', text: 'Claro.' },
    { speaker: 'Princesa Babi', text: 'Até agora... acho que o Rei Gelado...' },
    { speaker: 'Luís', text: 'KKKKKK mas por que ele?' },
    { speaker: 'Princesa Babi', text: 'EU SÓ QUERO UM PRÍNCIPE/PRINCESA PARA AMAR...' },
  ],
  laugh: 'Os dois caem na gargalhada no sofá. Os gatos olham feio.',
  unlockTitle: 'Nova roupa da princesa',
  unlockName: 'Rainha Gelada',
} as const;

/** The line after watching: the vampire outfit gets an exclusive one for its film. */
export function tvReaction(program: TvProgramId, isVampire: boolean, roll: number): string {
  if (program === 'vampire' && isVampire) return TV_VAMPIRE_EXCLUSIVE;
  const lines = TV_PROGRAMS[program].lines;
  return lines[Math.floor(roll * lines.length) % lines.length] ?? lines[0] ?? '';
}

// --- fridge ---------------------------------------------------------------------------------

export const FRIDGE_ITEM_IDS = [
  'water',
  'leftovers',
  'wine',
  'cat_food',
  'ice_cream_beans',
  'lemon',
  'soda',
  'brigadeiro',
] as const;
export type FridgeItemId = (typeof FRIDGE_ITEM_IDS)[number];

export interface FridgeItem {
  name: string;
  description: string;
  /** Prepared for the future inventory: what the item could become. */
  kind: 'drink' | 'food' | 'ingredient' | 'pet';
  consumable: boolean;
  collectible: boolean;
  /** Shown when A is pressed on it (nothing is taken yet). */
  reaction: string;
}

export const FRIDGE_ITEMS: Readonly<Record<FridgeItemId, FridgeItem>> = {
  water: {
    name: 'Água gelada',
    description: 'Hidratação: o verdadeiro poder do guerreiro.',
    kind: 'drink',
    consumable: true,
    collectible: true,
    reaction: 'Luís bebe um copo. Revigorante!',
  },
  leftovers: {
    name: 'Marmita de ontem',
    description: 'Arroz, feijão e um mistério. Melhor que ontem.',
    kind: 'food',
    consumable: true,
    collectible: true,
    reaction: 'Fica para o almoço de amanhã. Promessa.',
  },
  wine: {
    name: 'Vinho',
    description: 'Vinho — consumir com cautela, especialmente em território italiano.',
    kind: 'drink',
    consumable: true,
    collectible: true,
    reaction: 'Guardado para uma ocasião especial. Talvez na Villa Borghese...',
  },
  cat_food: {
    name: 'Sachê de gato',
    description: 'Sabor salmão. Tocheco e Virgílio sabem exatamente onde ele está.',
    kind: 'pet',
    consumable: false,
    collectible: true,
    reaction: 'Dois pares de olhos aparecem do nada. Melhor fechar rápido.',
  },
  ice_cream_beans: {
    name: 'Pote de sorvete',
    description: 'Diz "Napolitano". É feijão. Sempre é feijão.',
    kind: 'food',
    consumable: false,
    collectible: false,
    reaction: 'A maior decepção de toda criança brasileira.',
  },
  lemon: {
    name: 'Meio limão',
    description: 'Solitário, mas resiliente. Ingrediente de muitas receitas.',
    kind: 'ingredient',
    consumable: false,
    collectible: true,
    reaction: 'Um dia ele vai virar uma caipirinha. Ou um ceviche.',
  },
  soda: {
    name: 'Refrigerante',
    description: 'Já sem gás. Ninguém assume quem deixou aberto.',
    kind: 'drink',
    consumable: true,
    collectible: true,
    reaction: 'Pssst... nada. Nem um pssst.',
  },
  brigadeiro: {
    name: 'Brigadeiro de panela',
    description: 'Com a colher dentro. Para emergências emocionais.',
    kind: 'food',
    consumable: true,
    collectible: true,
    reaction: 'Só uma colherada. Ou duas. Talvez três.',
  },
};

// --- stove -----------------------------------------------------------------------------------

export const STOVE_LINES = [
  'Ovo frito: a especialidade da casa. Na verdade, o único item do cardápio.',
  'Luís mexe a panela com a confiança de um chef de televisão.',
  'Um cheirinho bom invade o apartamento. Os gatos aparecem para fiscalizar.',
];

// --- cats -----------------------------------------------------------------------------------

export const CAT_LINES: Readonly<
  Record<'tocheco' | 'virgilio' | 'sirius' | 'siena', readonly string[]>
> = {
  // De boa, na dele; se dá bem com humanos.
  tocheco: [
    'Tocheco aceita o carinho numa boa, ronronando baixinho.',
    'Tocheco esfrega a bochecha branca na sua mão e volta para a vida dele.',
    'Tocheco fecha os olhos devagar. Tudo tranquilo por aqui.',
  ],
  // Carente, ama carinho (depois de conquistado).
  virgilio: [
    'Virgílio se joga na sua mão pedindo mais carinho.',
    'Virgílio ronrona tão alto que dá para ouvir da cozinha.',
    'Virgílio encosta a cabeça em você e não quer que você pare nunca mais.',
  ],
  // Agitado, serelepe: o carinho vira brincadeira.
  sirius: [
    'Sirius aceita dois segundos de carinho e já sai correndo pela casa.',
    'Sirius rola no chão, agarra sua mão com as patinhas e quer brincar de novo.',
    'Sirius ronrona, morde de leve e dispara pelo corredor.',
  ],
  // A mais calma dos gatos: super fofa e molinha.
  siena: [
    'Siena se derrete no carinho, molinha como uma almofada.',
    'Siena ronrona baixinho e se espreguiça na mão do Luís, sem pressa nenhuma.',
    'Siena fecha os olhos e deixa o carinho continuar o tempo que for.',
  ],
};

export const CAT_MEOWS: Readonly<
  Record<'tocheco' | 'virgilio' | 'sirius' | 'siena', readonly string[]>
> = {
  tocheco: ['Miau!', 'MIAU!', 'Mrrau?'],
  virgilio: ['Miau.', 'Mrr...', 'Miau?'],
  sirius: ['Miau~'],
  siena: ['Miau.', 'Mrrr...', 'Miau~'],
};

// --- balcony & time of day -----------------------------------------------------------------

export type TimeOfDay = 'day' | 'night';

export function timeOfDay(date: Date): TimeOfDay {
  const h = date.getHours();
  return h >= 6 && h < 18 ? 'day' : 'night';
}

export const BALCONY_LINES: Readonly<Record<TimeOfDay, { sky: string }>> = {
  day: {
    sky: 'Um céu azul de São Paulo. Raro e precioso. Vale a foto.',
  },
  night: {
    sky: 'Algumas estrelas teimosas aparecem entre os prédios. A lua sorri.',
  },
};

/**
 * "Fumar um cigarro" on the balcony. The case (O Beijo, a gift from Babi) and the Venice
 * lighter (Luís's gift to her) are the owner's memory `beijo_tabaco`: the first time, its
 * photo opens. Only narration; nobody says anything they did not say.
 */
export const SMOKE_TEXT = {
  menu: 'Fumar um cigarro',
  title: 'Sacada',
  takeCase: 'Luís pega a caixinha de cigarros com O Beijo, de Klimt.',
  light: 'Luís acende o cigarro.',
  lightWithBabi: 'Babi acende o cigarro com o isqueiro de Veneza.',
  end: 'A fumaça sobe devagar e some entre os prédios.',
} as const;

// --- small household lines -----------------------------------------------------------------

export const WASHER_LINES = [
  'Roupa lavada: uma vitória doméstica silenciosa.',
  'A máquina centrifuga com a energia de uma escola de samba.',
  'Responsabilidade adulta: desbloqueada. De novo.',
];
export const LITTER_DONE = 'Missão concluída: guerreiro sanitário.';
export const SINK_DONE = 'A louça brilha. Até o reflexo de Luís aparece nos pratos.';
export const TOILET_LINES = {
  use: 'Alguns minutos de reflexão profunda depois...',
  flush: 'Glub glub. Missão discreta concluída.',
};
