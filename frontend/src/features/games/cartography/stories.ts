import type { ScriptChoice } from './content';

/**
 * Story scenes from the couple's real stories (docs/narrative-bible.md §8 and §9): every line
 * as data. Lines marked [real] are the owner's; the rest is fiction around them and can be
 * rewritten freely (docs/dialogue-to-write.md).
 */

// --- "Consumir com cautela": the wine stand and Goethe (bible §8) ---------------------------

export const WINE_QUEST = {
  id: 'consumir_com_cautela',
  title: 'Consumir com cautela',
  /** Where it starts (Missões, "Missões extras por fazer"). */
  hint: 'Passe na tenda de vinho no meio da Villa Borghese.',
  objectives: {
    tenda: 'Volte à tenda de vinho com a Princesa Babi.',
    goethe: 'Sente com a Princesa Babi aos pés de Goethe.',
  },
  /** Narrative events (save.narrative.completed). */
  events: {
    /** The vendor's Brazilian song (node "Uma música sem nome"). */
    song: 'tenda_musica',
    /** The wine and what came after (node "O vinho da tenda"). */
    wine: 'vinho_tenda',
    /** Sitting at Goethe's feet with Lover playing. */
    goethe: 'noite_goethe',
  },
} as const;
export type WineObjective = keyof typeof WINE_QUEST.objectives;

export const WINE_STAND = {
  /** The stand's top-left tile (drawn at runtime: 3 × 2 tiles, solid): in the middle of the
   * Piazza di Siena, the empty sand oval inside the Villa Borghese (nothing else around it; Luís
   * walks through part of the park to get there, and Goethe is just south). */
  tile: { x: 69, y: 101 },
  width: 3,
  height: 2,
  interactionId: 'tenda_vinho',
  name: 'Tenda de vinho',
  vendorName: 'Moço da tenda',
  /** His sprite (town_cast.py `vinheiro`), behind the counter. */
  vendorId: 'vinheiro' as const,
  /** Babi counts as "with Luís" within this distance (px). */
  togetherPx: 64,
  /** Alone, before the story. */
  alone: [
    'Vinho da casa. A casa é aquela tenda.',
    'Mas vinho não se bebe sozinho, guerreiro. Volte com companhia.',
  ],
  /** After the night: one callback. */
  after: 'Hoje com moderação, guerreiro?',
  afterChoice: [
    { id: 'sim', label: 'Com moderação.', reply: ['Bravo. A tenda agradece.'] },
    { id: 'agua', label: 'Só uma água, por favor.', reply: ['Saggio. Muito sábio.'] },
  ] satisfies ScriptChoice[],
  /** The night (Babi along). */
  greeting: 'Vinho da casa. A casa é aquela tenda.',
  hearsPortuguese: ['…Brasiliani?', 'Conosco questa!'],
  humming: '(O moço da tenda cantarola uma música brasileira.)',
  luisKnows: [
    { id: 'canta', label: '(Cantar junto)', reply: [] },
    { id: 'conheco', label: 'Eu conheço essa!', reply: [] },
    { id: 'assobia', label: '(Assobiar o refrão)', reply: [] },
  ] satisfies ScriptChoice[],
  vendorDelighted: 'Bravo! O guerreiro sabe!',
  /** [real] Babi did not know the song. */
  babiDoesNotKnow: [
    '…Eu não conheço essa música.',
    'Como é que um italiano numa tenda conhece e eu não?',
  ],
  bmoSong: [
    'BMO tentou identificar a música.',
    'Nenhum resultado.',
    'Só o Guerreiro Luís e o moço da tenda sabem qual é.',
  ],
  pour: 'Dois copos de vinho da casa.',
  toast: [
    { id: 'saude', label: 'Saúde!', reply: [] },
    { id: 'goethe', label: 'Ao Goethe!', reply: [] },
    { id: 'tenda', label: 'Esse vinho tem gosto de tenda.', reply: [] },
  ] satisfies ScriptChoice[],
  babiToast: 'Saúde, Lui!',
  later: 'Um tempo e alguns copos depois…',
  /** Off-screen: wobble, green tint, a bush, fade. Never graphic. */
  incident: '(O Guerreiro Luís precisou de um momento com um arbusto.)',
  /** [real] His reaction is the player's: he was embarrassed. */
  reaction: [
    { id: 'silencio', label: '…', reply: [] },
    { id: 'negar', label: 'Isso não aconteceu.', reply: [] },
    { id: 'tenda', label: 'A culpa é da tenda.', reply: [] },
  ] satisfies ScriptChoice[],
  /** [real] One line of "nojo", as a joke; then the space is "Tá tudo bem"'s. */
  babiNojo: 'Que nojoooo, Luís!',
  /** [real] The owner may add her own words here. */
  babiOk: ['Tá tudo bem, não se preocupe, é o efeito do verão europeu.'],
  bmoIncident: [
    'BMO registrou o evento.',
    'Classificação: nojento.',
    'Mas a Princesa Babi não foi embora.',
    'BMO não sabe em que pasta colocar isso.',
  ],
  babiGoethe: 'O parque está fechando, vamos sentar ali perto da estátua do Goethe.',
} as const;

export const GOETHE_NIGHT = {
  /** The Tiled interaction of the Goethe monument (overworld). */
  interactionId: 'goethe_statue',
  memoryId: 'goethe_monument',
  option: 'Sentar com a Babi',
  sit: 'Os dois sentam aos pés de Goethe.',
  /** Babi, once they sit (owner's line). */
  babi: 'Goethe nos observando cometer atrocidades contra a enologia italiana.',
  song: {
    url: 'personal/music/lover-you-shouldve-come-over.mp3',
    title: "Lover, You Should've Come Over",
    artist: 'Jeff Buckley',
  },
  nowPlaying: 'Tocando',
  /** Narration while the song plays (no dialogue of theirs is invented). */
  narration: ['Eles conversam sobre tudo e sobre nada.', 'A Villa fica quieta. A música, não.'],
  bmo: ['BMO não vai registrar a conversa.', 'Algumas coisas BMO só guarda.'],
  done: 'Missão concluída',
} as const;

/** The fridge wine, after the night (one callback). */
export const WINE_FRIDGE_AFTER = 'Vinho. Você sabe o que fez.';

/** Playing Lover at Golden Park after the night at Goethe. */
export const LOVER_ECHO = ['BMO já ouviu essa música antes.', 'Num lugar com um homem de pedra.'];

// --- Chapter IV: the date at the Peruvian restaurant ----------------------------------------

export const DATE_NIGHT = {
  /** Recorded when Luís and Babi sit together at the restaurant's date table. */
  event: 'encontro_peruano',
} as const;

// --- 67% at the UBA (bible §9.1) -------------------------------------------------------------

export const SIXTY_SEVEN = {
  event: 'piada_67',
  /** [real] Babi asks, after a drink (once per visit). */
  babiAsks: 'Quão bêbado você está?',
  /** [real] Every answer is the same. */
  answers: [
    { id: 'a', label: '67%', reply: [] },
    { id: 'b', label: '67%.', reply: [] },
    { id: 'c', label: '67%!', reply: [] },
  ] satisfies ScriptChoice[],
  babiNods: 'Sabia.',
  /** Luís's question in Babi's menu (after the first time, at the UBA). */
  luisAsks: 'Quão bêbada você está?',
  /** [real] */
  babiAnswer: '67%.',
} as const;

// --- "Vai lá, Lui" (bible §9.4) --------------------------------------------------------------

export const GO_FOR_A_WALK = {
  event: 'vai_la_lui',
  /** [real] Luís, in Babi's menu at the UBA. */
  option: 'Preciso me mexer, vou dar uma volta.',
  /** [real] */
  babi: 'Vai lá, Lui.',
} as const;

// --- the carbonara (bible §9.2) --------------------------------------------------------------

export const CARBONARA = {
  recipeId: 'carbonara',
  mealId: 'meal_carbonara',
  /** Luís adds bacon (always offered after cooking it at home; never a mistake). */
  baconEvent: 'carbonara_bacon',
  /** First shared carbonara (node "A carbonara do Luís"). */
  sharedEvent: 'carbonara_do_luis',
  baconTitle: 'Bacon',
  baconChoice: [
    { id: 'bacon', label: 'Colocar bacon. Muito bacon.', reply: [] },
    { id: 'roma', label: 'Só o guanciale, como em Roma.', reply: [] },
  ] satisfies ScriptChoice[],
  withBacon: 'Carbonara do Guerreiro: com bacon extra.',
  bmoBacon: ['BMO contou o bacon.', 'Depois BMO parou de contar.'],
  /** The shared meal when the dish is carbonara: Luís says "Eu que fiz!" first. */
  luisAfter: [
    { id: 'nao_ficou_bom', label: 'Não ficou tão bom.', reply: [] },
    { id: 'bacon', label: 'Coloquei bacon extra.', reply: [] },
    { id: 'silencio', label: '…', reply: [] },
  ] satisfies ScriptChoice[],
  /** [real] */
  babi: 'Obrigada! Ficou muito bom.',
} as const;
