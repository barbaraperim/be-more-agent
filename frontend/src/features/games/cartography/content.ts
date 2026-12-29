import type { MemoryId } from '../state/save';
import { IMPOSTOR_EVENTS } from '../impostor/quest';
import { RECIPES } from '../peru/recipes';
import { CARBONARA, SIXTY_SEVEN, WINE_QUEST } from './stories';

/**
 * Projeto Cartografia: every line, node and connection (pure data, Brazilian Portuguese).
 * The story is in docs/narrative-bible.md; how to add things is in docs/cartography.md.
 *
 * Nothing here may reveal the ending: the project's final name lives only in
 * `CARTOGRAPHY_TEXT.finalTitle`, shown from stage 4 on.
 */

// --- narrative events (ids in save.narrative.completed) ---------------------------------------

export const STORY = {
  /** BMO explained its problem and the project was activated. */
  activated: 'cartografia_ativada',
  /** The prologue's first phenomenon: the cats came to Luís for no reason. */
  firstPhenomenon: 'fenomeno_gatos',
  /** BMO's hint after leaving the apartment, and Babi's call (Chapter I begins). */
  babiCall: 'chamado_babi',
  /** Luís arrived at Golden Park after Babi's call. */
  babiVisited: 'visita_golden_park',
} as const;

export const MILESTONES = {
  prologue: 'prologo',
  /** Chapter I closes when Luís arrives at Golden Park after Babi's call. */
  chapter1: 'capitulo_1',
  /** Stage 3 of the interface (solid lines): reached later in the story. */
  interdependence: 'cartografia_interdependencia',
  /** Stage 4: the final transformation (spoiler, docs/narrative-ending.md). */
  network: 'rede_de_afetos',
} as const;

// --- quests --------------------------------------------------------------------------------

export const MAIN_QUEST = {
  id: 'uma_cartografia_incompleta',
  title: 'Uma cartografia incompleta',
  objectives: {
    investigar_apartamento: 'Investigue algo incomum em seu apartamento.',
    ver_cartografia: 'Veja o Projeto Cartografia no menu do BMO (▲).',
    explorar: 'Saia e explore a cidade.',
    visitar_babi: 'Visite a Princesa Babi no Golden Park.',
  },
} as const;
export type MainObjective = keyof typeof MAIN_QUEST.objectives;

// --- interface text ------------------------------------------------------------------------

export const CARTOGRAPHY_TEXT = {
  title: 'Projeto Cartografia',
  /** Stage 4 only (never earlier: it is the ending's reveal). */
  finalTitle: 'Rede de Afetos',
  menuNew: '(novo)',
  stageLabels: {
    1: 'Registros',
    2: 'Conexões não classificadas',
    3: 'Fenômenos observados',
    4: 'Conexões',
  },
  empty: 'Nenhum registro ainda. BMO está esperando o primeiro fenômeno.',
  unnamed: (n: number) => `Registro ${String(n).padStart(2, '0')}`,
  newNode: 'Novo fenômeno registrado!',
  newNodes: 'Novos fenômenos registrados!',
  newConnection: 'Nova conexão identificada!',
  /** "3 fenômenos" (several new at once, in one notification). */
  nodeCount: (n: number) => `${n} fenômenos`,
  /** "+ 2 conexões" (new connections alongside new phenomena). */
  linkCount: (n: number) => `+ ${n} ${n === 1 ? 'conexão' : 'conexões'}`,
  newObservation: 'BMO fez uma observação',
  observationsTitle: 'Hipóteses de BMO',
  observationsEmpty: 'BMO ainda não formulou nenhuma hipótese.',
  connectionsTitle: 'Conexões',
  noConnections: 'Nenhuma conexão identificada. Ainda.',
  bmoNote: 'BMO',
  mission: 'Missão',
  hintGraph: 'A: abrir  ▲: lista  B: sair',
  hintList: 'A: abrir  ▲: hipóteses  B: sair',
  hintObservations: '▲: mapa  B: sair',
  hintDetail: 'A: seguir  B: voltar',
  openMemory: 'Ver memória',
  openCatedex: 'Ver no Catedex',
  newMission: 'Nova missão!',
  objectiveDone: 'Objetivo concluído',
  activation: [
    'PROJETO CARTOGRAFIA',
    'Status: experimental',
    'Objetivo: descobrir uma coisa que ainda não tem nome.',
    'Método: registrar fenômenos não classificados.',
    'Pesquisador responsável: BMO',
    'Pesquisador de campo: Guerreiro Luís Argeu',
  ],
} as const;

export const CATEGORY_LABELS = {
  pessoa: 'Pessoa',
  gato: 'Gato',
  lugar: 'Lugar',
  objeto: 'Objeto',
  memoria: 'Memória',
  musica: 'Música',
  arte: 'Arte',
  experiencia: 'Experiência',
  atividade: 'Atividade',
} as const;
export type NodeCategory = keyof typeof CATEGORY_LABELS;

// --- the prologue (docs/narrative-bible.md §7) --------------------------------------------

export const BMO = 'BMO';

export interface ScriptChoice {
  id: string;
  label: string;
  reply: readonly string[];
}

export const PROLOGUE = {
  /** New game: Luís is asleep. Saves that already had an adventure skip the first line. */
  wake: ['Luís! Luís! Acorde!'],
  call: ['Luís! Luís!'],
  problem: [
    'BMO encontrou um problema muito sério.',
    'BMO estava fazendo um mapa do mundo.',
    'BMO colocou as casas, as árvores, os gatos e até os lugares onde os gatos fazem cocô.',
    'Mas tem uma coisa que BMO não consegue colocar no mapa.',
    'BMO não sabe o que ela é.',
  ],
  firstChoice: [
    { id: 'que_coisas', label: 'Que coisa?', reply: ['É exatamente isso que BMO quer descobrir!'] },
    {
      id: 'esqueceu',
      label: 'Você esqueceu algum lugar?',
      reply: ['BMO nunca esquece lugares. BMO conferiu três vezes. E uma quarta, por segurança.'],
    },
    {
      id: 'coco',
      label: 'Por que você mapeou o cocô dos gatos?',
      reply: ['Ciência, Luís. Ciência não escolhe o que mapeia.'],
    },
  ] satisfies readonly ScriptChoice[],
  mystery: [
    'BMO não consegue ver essa coisa. Nem medir. Nem dar um nome.',
    'Mas BMO sabe que ela existe, porque ela deixa rastros.',
    'Tem lugares que parecem maiores por dentro.',
    'Tem objetos que parecem guardar coisas que não estão neles.',
    'E tem coisas que continuam acontecendo mesmo depois de terem acabado.',
    'BMO acha que, se mapear todos os rastros, vai descobrir o que ela é.',
    'BMO sabe que você gosta de fazer mapas. Eles têm até trens.',
    'Você é a pessoa mais qualificada da cidade.',
    'Você pode ajudar BMO a investigar?',
  ],
  secondChoice: [
    {
      id: 'vamos',
      label: 'Vamos investigar!',
      reply: ['EBA! BMO sabia que podia contar com um guerreiro!'],
    },
    {
      id: 'estranho',
      label: 'Isso parece estranho.',
      reply: ['Muito estranho. Por isso BMO precisa de um guerreiro.'],
    },
    {
      id: 'dormir',
      label: 'BMO, você precisa dormir.',
      reply: ['BMO dormiu ontem. Durante o sono, BMO teve mais perguntas. Vamos investigar!'],
    },
  ] satisfies readonly ScriptChoice[],
  afterActivation: [
    'Pronto! Cada rastro que a gente encontrar, BMO guarda aqui.',
    'Primeira tarefa: procurar um rastro aqui mesmo, no apartamento.',
  ],
  firstPhenomenon: [
    'Espera. Os gatos vieram até você.',
    'Não tinha comida. Não tinha caixa. Não tinha nenhum motivo.',
    'BMO não consegue explicar isso.',
    'É um rastro! Um rastro da coisa que BMO está procurando!',
  ],
  afterFirstPhenomenon: [
    'BMO guardou no Projeto Cartografia.',
    'Aperta o triângulo ▲ para abrir o menu do BMO e dá uma olhada!',
  ],
  /** Trying to leave before the first phenomenon (prologue mission: the apartment). */
  investigateFirst: ['Espera! BMO quer procurar um rastro aqui no apartamento primeiro.'],
  /** Trying to leave before looking at the Cartografia (prologue mission). */
  seeCartographyFirst: [
    'Espera! Antes de sair, olha o Projeto Cartografia.',
    'Aperta o triângulo ▲: está no menu do BMO.',
  ],
  /** After the first look at the Cartografia. */
  afterCartography: [
    'Viu? É ali que BMO guarda os rastros.',
    'Tudo deve ter uma classificação.',
    'BMO acha que, juntando bastante, vai entender o que é a coisa.',
    'E lá fora deve ter muito mais.',
  ],
  outside: [
    'BMO detectou leituras estranhas em vários lugares da cidade.',
    'BMO marcou no mapa. Mais ou menos.',
  ],
  babiCalling: ['Luís! A Princesa Babi está chamando.'],
  babiChoice: [
    { id: 'ia_chamar', label: 'Eu ia te chamar agora mesmo!', reply: [] },
    { id: 'atender', label: 'Atender', reply: [] },
    { id: 'sei_la', label: 'Sei lá, ai.', reply: [] },
  ] satisfies readonly ScriptChoice[],
  /** Owner's line (docs/dialogue-to-write.md §3.1). */
  babiLine: [
    'Oi, Lui! Quer vir em casa? Quero te mostrar uma coisa, comprei lençóis novos, ou talvez seja outra coisa...',
  ],
  afterBabiCall: ['A Princesa Babi também investiga coisas estranhas.', 'Talvez ela tenha dados.'],
  /** Arriving at Golden Park: BMO presents the project to Babi. */
  goldenPark: [
    'Princesa Babi! BMO está investigando uma coisa que ainda não tem nome.',
    'BMO chama os rastros dela de fenômenos não classificados.',
  ],
  /** [real] Babi's answer. */
  babiPhenomena: ['Hmmm, não gosto muito de fenomenologia, mas gosto de classificar!'],
} as const;

/** Lines when "Sei lá, ai" is picked: BMO notes it, once. */
export const SEI_LA_AI = 'BMO registrou: "sei lá, ai". BMO ainda não sabe o que significa.';

// --- BMO's observations (queued, never blocking) ------------------------------------------

export interface ObservationDefinition {
  id: string;
  /** Narrative event that unlocks it (save.narrative.completed). */
  event: string;
  lines: readonly string[];
}

export const OBSERVATIONS: readonly ObservationDefinition[] = [
  {
    id: 'obs_guarda_roupa',
    event: 'obs_guarda_roupa',
    lines: [
      'BMO notou que você mudou de roupa.',
      'Os gatos não notaram.',
      'Hipótese: gatos não ligam para moda.',
    ],
  },
  {
    id: 'obs_tigela',
    event: 'obs_tigela',
    lines: [
      'Os gatos correram até a tigela.',
      'Esse fenômeno BMO consegue explicar.',
      'Chama-se fome.',
    ],
  },
  {
    id: 'obs_sacada',
    event: 'obs_sacada',
    lines: ['BMO olhou o céu pela sacada.', 'Ele está no lugar certo.', 'Pelo menos isso.'],
  },
  {
    id: 'obs_sei_la_ai',
    event: 'obs_sei_la_ai',
    lines: ['O Guerreiro Luís disse "sei lá, ai".', 'BMO ainda não sabe o que significa.'],
  },
  {
    id: 'obs_67',
    event: 'obs_67',
    lines: ['BMO mediu também. Deu 67%.', 'BMO não sabe como vocês fazem isso.'],
  },
  {
    id: 'obs_vai_la_lui',
    event: 'obs_vai_la_lui',
    lines: [
      'Luís foi dar uma volta. A Princesa Babi ficou.',
      'BMO verificou: nada quebrou.',
      'Hipótese: estar junto não é a mesma coisa que estar perto.',
    ],
  },
  {
    id: 'obs_carbonara',
    event: 'obs_carbonara',
    lines: [
      'A Princesa Babi não é muito fã de massa. BMO verificou.',
      'Mas ela comeu tudo.',
      'BMO acha que o ingrediente principal não estava na receita.',
    ],
  },
];

// --- nodes ---------------------------------------------------------------------------------

/**
 * The one-time reactions to a record shown to someone (discoveries/content.ts, `show_record`,
 * `once`): any of them puts "Uma música reconhecida" on the sheet. Kept here as ids (no import
 * of the discoveries' content); a test checks the list matches.
 */
export const RECOGNIZED_RECORD_EVENTS = [
  'descoberta_disco_lestat_cabaret_musico',
  'descoberta_disco_lestat_cabaret',
  'descoberta_disco_lestat_hamilton',
  'descoberta_disco_lestat_rocky',
  'descoberta_disco_lestat_lithium',
  'descoberta_disco_musico_cabaret',
  'descoberta_disco_musico_lover',
  'descoberta_disco_musico_uba',
  'descoberta_disco_artista_cabaret',
  'descoberta_disco_fa_rocky',
  'descoberta_disco_bibliotecaria_lithium',
] as const;

/**
 * Luís talked with each friend at least once (their node in the Rede de Afetos). Gi and Annie
 * are Babi's friends, Vic and Belly are Luís's (owner's decision, 2026-12-26).
 */
export const FRIEND_EVENTS = {
  gi: 'conversou_gi',
  annie: 'conversou_annie',
  vic: 'conversou_vic',
  belly: 'conversou_belly',
} as const;

/** When a node is discovered: derived from existing progress, never stored twice. */
export type NodeUnlock =
  | { kind: 'active' }
  | { kind: 'event'; id: string }
  | { kind: 'memory'; id: MemoryId }
  | { kind: 'cat'; id: string }
  | { kind: 'location'; id: string }
  | { kind: 'recipe'; id: string }
  | { kind: 'record'; id: string }
  /** A shared activity with Babi done at least once (companions/activities.ts). */
  | { kind: 'activity'; id: string }
  /** A narrative milestone (save.narrative.milestones). */
  | { kind: 'milestone'; id: string }
  /** The 40s mural was looked at (UNESP). */
  | { kind: 'mural' }
  /** A quest (a chapter) was started, or is already done. */
  | { kind: 'quest'; id: string }
  | { kind: 'any'; of: readonly NodeUnlock[] }
  | { kind: 'all'; of: readonly NodeUnlock[] };

/**
 * Been to the Villa Borghese: its discovery zones only cover the gates, so the wine stand and
 * Goethe (both inside it) count too. Used by Chapter III and the Villa's node.
 */
export const VILLA_VISITED: NodeUnlock = {
  kind: 'any',
  of: [
    { kind: 'location', id: 'villa_borghese' },
    { kind: 'event', id: WINE_QUEST.events.wine },
    { kind: 'event', id: WINE_QUEST.events.goethe },
  ],
};

/**
 * Been to the UNESP: the campus is discovered only at the portaria and the salas, and the
 * library's door can be reached without crossing either, so the library counts too. Used by
 * Chapter VI and the UNESP node.
 */
export const UNESP_VISITED: NodeUnlock = {
  kind: 'any',
  of: [
    { kind: 'location', id: 'unesp' },
    { kind: 'location', id: 'unesp_library' },
  ],
};

/** What A opens from a node's page, besides its text. */
export type NodeLink = { kind: 'memory'; id: MemoryId } | { kind: 'cat'; id: string };

export interface NodeDefinition {
  id: string;
  category: NodeCategory;
  /** Full name (page title). Memories may leave it empty: the memory's title is used. */
  title: string;
  description: string;
  /** BMO's note on this record. */
  bmo: readonly string[];
  unlock: NodeUnlock;
  /**
   * Fixed place on the cartography sheet (0–480 × 0–300). Fixed on purpose: a new discovery
   * never rearranges the others. Keep at least ~26 px between nodes.
   */
  at: { x: number; y: number };
  link?: NodeLink;
}

export const NODES: readonly NodeDefinition[] = [
  // Residencial Up Club (left)
  {
    id: 'luis',
    category: 'pessoa',
    title: 'Guerreiro Luís Argeu',
    description: 'Pesquisador de campo. Gosta de fazer mapas. Eles têm até trens.',
    bmo: ['Pesquisador e pesquisado ao mesmo tempo.', 'BMO acha isso confuso.'],
    unlock: { kind: 'active' },
    at: { x: 130, y: 165 },
  },
  {
    id: 'fenomeno_001',
    category: 'experiencia',
    title: 'Fenômeno 001: atração felina inexplicável',
    description: 'Os gatos vieram até Luís. Não havia comida envolvida.',
    bmo: ['Classificação: pendente.', 'Motivo: nenhum.', 'BMO vai continuar observando.'],
    unlock: { kind: 'event', id: STORY.firstPhenomenon },
    at: { x: 45, y: 120 },
  },
  {
    id: 'up_club',
    category: 'lugar',
    title: 'Residencial Up Club',
    description: 'O apartamento do Guerreiro Luís. O sofá é o melhor lugar da casa.',
    bmo: ['BMO mapeou todos os cômodos.', 'Mesmo assim, parece maior por dentro.'],
    unlock: { kind: 'location', id: 'luis_apartment' },
    at: { x: 75, y: 170 },
  },
  {
    id: 'tocheco',
    category: 'gato',
    title: 'Tocheco',
    description: 'De boa, na dele. Mora com o Guerreiro Luís.',
    bmo: ['Tocheco dorme em lugares altos.', 'De vez em quando, em cabeças.'],
    unlock: { kind: 'cat', id: 'tocheco' },
    at: { x: 35, y: 215 },
    link: { kind: 'cat', id: 'tocheco' },
  },
  {
    id: 'virgilio',
    category: 'gato',
    title: 'Virgílio',
    description: 'Mia pedindo carinho. Quando o carinho chega, ele vai embora.',
    bmo: ['BMO não entendeu o Virgílio.', 'BMO acha que o Virgílio também não.'],
    unlock: { kind: 'cat', id: 'virgilio' },
    at: { x: 85, y: 230 },
    link: { kind: 'cat', id: 'virgilio' },
  },
  {
    id: 'mem_mirror_photo',
    category: 'memoria',
    title: '',
    description: 'Uma foto guardada dentro de um espelho redondo.',
    bmo: ['Esta imagem ocupa poucos megabytes.', 'Por que parece ocupar tanto espaço em vocês?'],
    unlock: { kind: 'memory', id: 'mirror_photo' },
    at: { x: 95, y: 110 },
    link: { kind: 'memory', id: 'mirror_photo' },
  },
  {
    id: 'bmo',
    category: 'pessoa',
    title: 'BMO',
    description: 'Pesquisador responsável pelo Projeto Cartografia.',
    bmo: ['BMO não sabia que podia se registrar.', 'Parece um erro de categoria.'],
    // When BMO notices it is drawing the wrong kind of map (end of Chapter III).
    unlock: { kind: 'milestone', id: MILESTONES.interdependence },
    at: { x: 130, y: 205 },
  },
  {
    id: 'theatre',
    category: 'lugar',
    title: 'Théâtre des Vampires',
    description: 'Um teatro escondido no bosque.',
    bmo: ['Ninguém marcou este teatro no mapa.', 'BMO marcou.'],
    unlock: { kind: 'location', id: 'theatre_vampires' },
    at: { x: 40, y: 270 },
  },
  {
    id: 'mem_shower_song',
    category: 'musica',
    title: '',
    description: 'Uma gravação antiga do Guerreiro Luís cantando.',
    bmo: ['Essa gravação ficou guardada por anos.', 'Alguém procurou até achar.'],
    unlock: { kind: 'memory', id: 'shower_song' },
    at: { x: 165, y: 215 },
    link: { kind: 'memory', id: 'shower_song' },
  },

  // Restaurante Peruano (top left)
  {
    id: 'peruano',
    category: 'lugar',
    title: 'Restaurante Peruano',
    description: 'Ceviche, lhamas na parede e uma mesa com flores.',
    bmo: ['BMO analisou o cardápio.', 'Nenhum prato explica a mesa com flores.'],
    unlock: { kind: 'location', id: 'peruvian_restaurant' },
    at: { x: 95, y: 40 },
  },
  {
    id: 'mem_date',
    category: 'memoria',
    title: '',
    description: 'Um date, visto pelos olhos da princesa.',
    bmo: ['Mesma mesa. Mesmo restaurante.', 'Ponto de vista diferente.'],
    unlock: { kind: 'memory', id: 'date_with_luis_pov' },
    at: { x: 150, y: 60 },
    link: { kind: 'memory', id: 'date_with_luis_pov' },
  },

  {
    id: 'receita_do_chef',
    category: 'atividade',
    title: 'Uma receita do chef',
    description: 'Aprendida no restaurante peruano. Com ingredientes e instruções.',
    bmo: ['Ingredientes, quantidades, instruções.', 'BMO conferiu: está tudo lá.'],
    unlock: {
      kind: 'any',
      of: RECIPES.filter((r) => r.unlock !== 'found').map(
        (r) => ({ kind: 'recipe', id: r.id }) as const,
      ),
    },
    at: { x: 40, y: 55 },
  },

  // Villa Borghese (top centre)
  {
    id: 'villa_borghese',
    category: 'lugar',
    title: 'Villa Borghese',
    description: 'Um parque de Roma dentro de uma cidade do interior paulista.',
    bmo: ['BMO verificou: Roma não fica aqui.', 'Mesmo assim, fica.'],
    unlock: VILLA_VISITED,
    at: { x: 245, y: 65 },
  },
  {
    id: 'mem_goethe',
    category: 'memoria',
    title: '',
    description: 'Um homem de pedra, um banco, uma conversa.',
    bmo: ['Goethe estava lá o tempo todo.', 'Mas só agora ficou importante.'],
    unlock: { kind: 'memory', id: 'goethe_monument' },
    at: { x: 205, y: 30 },
    link: { kind: 'memory', id: 'goethe_monument' },
  },
  {
    id: 'mem_villa_map',
    category: 'memoria',
    title: '',
    description: 'A placa com o mapa na entrada do parque.',
    bmo: ['Um mapa dentro do mapa.', 'BMO ficou com um pouco de inveja.'],
    unlock: { kind: 'memory', id: 'villa_borghese_map' },
    at: { x: 285, y: 25 },
    link: { kind: 'memory', id: 'villa_borghese_map' },
  },
  {
    id: 'carbonara',
    category: 'atividade',
    title: 'Spaghetti alla Carbonara',
    description: 'Uma receita romana encontrada na Villa Borghese.',
    bmo: ['Em Roma, a carbonara não leva creme de leite.', 'Leva guanciale. Ou muito bacon.'],
    unlock: { kind: 'recipe', id: 'carbonara' },
    at: { x: 205, y: 110 },
  },
  {
    id: 'record_lover',
    category: 'musica',
    title: "Lover, You Should've Come Over",
    description: 'Jeff Buckley. Um disco na estante da Princesa Babi.',
    bmo: ['BMO já ouviu essa música antes.', 'Num lugar com um homem de pedra.'],
    unlock: { kind: 'record', id: 'lover_you_shouldve_come_over' },
    at: { x: 335, y: 45 },
  },
  {
    id: 'musica_sem_nome',
    category: 'musica',
    title: 'Uma música sem nome',
    description: 'Uma música brasileira, numa tenda em Roma. O Luís conhecia.',
    bmo: ['Registro incompleto.', 'Mesmo assim, registrado.'],
    unlock: { kind: 'event', id: WINE_QUEST.events.song },
    at: { x: 270, y: 105 },
  },
  {
    id: 'vinho_tenda',
    category: 'experiencia',
    title: 'O vinho da tenda',
    description: 'Vinho da casa. A casa era uma tenda.',
    bmo: ['Classificação: nojento.', 'Mas ninguém foi embora.'],
    unlock: { kind: 'event', id: WINE_QUEST.events.wine },
    at: { x: 180, y: 85 },
  },
  {
    id: 'carbonara_luis',
    category: 'experiencia',
    title: 'A carbonara do Luís',
    description: 'Com muito bacon. "Não ficou tão bom." Ficou.',
    bmo: ['O Guerreiro Luís sempre diz que não ficou bom.', 'A Princesa Babi sempre come tudo.'],
    unlock: { kind: 'event', id: CARBONARA.sharedEvent },
    at: { x: 180, y: 140 },
  },

  // Golden Park (right)
  {
    id: 'babi',
    category: 'pessoa',
    title: 'Princesa Babi',
    description: 'Investiga como as criaturas se relacionam com seus mundos.',
    bmo: ['Ela também investiga.', 'BMO ainda não sabe se isso é concorrência ou colaboração.'],
    unlock: {
      kind: 'any',
      of: [
        { kind: 'event', id: STORY.babiCall },
        { kind: 'location', id: 'babi_apartment' },
      ],
    },
    at: { x: 335, y: 160 },
  },
  {
    id: 'golden_park',
    category: 'lugar',
    title: 'Golden Park',
    description: 'O apartamento da Princesa Babi. Discos, livros e café.',
    bmo: ['Tem mais livros do que BMO consegue indexar.'],
    unlock: { kind: 'location', id: 'babi_apartment' },
    at: { x: 400, y: 140 },
  },
  {
    id: 'sirius',
    category: 'gato',
    title: 'Sirius',
    description: 'Quer brincar sempre. Arranha todo mundo.',
    bmo: ['O Guerreiro Luís continua tentando.', 'Sirius ainda não decidiu.'],
    unlock: { kind: 'cat', id: 'sirius' },
    at: { x: 445, y: 105 },
    link: { kind: 'cat', id: 'sirius' },
  },
  {
    id: 'siena',
    category: 'gato',
    title: 'Siena',
    description: 'A gata da Gi. A mais calma de todas.',
    bmo: ['Siena deixa virar de ponta-cabeça.', 'BMO não recomenda tentar com o Sirius.'],
    unlock: { kind: 'cat', id: 'siena' },
    at: { x: 450, y: 180 },
    link: { kind: 'cat', id: 'siena' },
  },
  {
    id: 'um_disco',
    category: 'musica',
    title: 'Um disco na vitrola',
    description: 'Um disco tocando na vitrola da Princesa Babi.',
    bmo: ['BMO mediu o disco: trinta centímetros.', 'A música ocupou o apartamento inteiro.'],
    unlock: { kind: 'activity', id: 'listen_music' },
    at: { x: 380, y: 110 },
  },
  {
    id: 'uma_danca',
    category: 'atividade',
    title: 'Uma dança',
    description: 'O Guerreiro Luís e a Princesa Babi, dançando.',
    bmo: ['BMO contou os passos.', 'Alguns não estavam na coreografia.'],
    unlock: {
      kind: 'any',
      of: [
        { kind: 'activity', id: 'dance_together_uba' },
        { kind: 'activity', id: 'dance_together_golden_park' },
      ],
    },
    at: { x: 380, y: 200 },
  },
  {
    id: 'mem_klimt_fan',
    category: 'arte',
    title: '',
    description: 'Um leque de Klimt, trazido da Itália.',
    bmo: ['BMO analisou o leque.', 'Ele contém um beijo.', 'BMO não encontrou isso nos metadados.'],
    unlock: { kind: 'memory', id: 'klimt_fan' },
    at: { x: 330, y: 105 },
    link: { kind: 'memory', id: 'klimt_fan' },
  },
  {
    id: 'mem_beijo_tabaco',
    category: 'memoria',
    title: '',
    description: 'Uma caixinha com O Beijo e um isqueiro de Veneza. Presentes trocados.',
    bmo: [
      'BMO analisou a caixinha.',
      'Por fora, um beijo. Por dentro, cigarros.',
      'O isqueiro veio de Veneza e foi parar na mão da princesa.',
    ],
    unlock: { kind: 'memory', id: 'beijo_tabaco' },
    at: { x: 125, y: 268 },
    link: { kind: 'memory', id: 'beijo_tabaco' },
  },
  {
    id: 'mem_cabaret',
    category: 'musica',
    title: '',
    description: 'O disco do Cabaret. Um presente de aniversário.',
    bmo: ['BMO analisou o disco. Ele contém música.', 'Mas parece que também contém uma pessoa.'],
    unlock: { kind: 'memory', id: 'cabaret_vinyl' },
    at: { x: 395, y: 75 },
    link: { kind: 'memory', id: 'cabaret_vinyl' },
  },

  // UBA Taverna (bottom centre)
  {
    id: 'uba',
    category: 'lugar',
    title: 'UBA Taverna',
    description: 'Barulhento do jeito certo.',
    bmo: [
      'Muitas pessoas. Muita música.',
      'BMO acha que a coisa que ele procura não acontece só entre duas pessoas.',
    ],
    unlock: { kind: 'location', id: 'bar_uba' },
    at: { x: 250, y: 245 },
  },
  {
    id: 'mem_uba_night',
    category: 'memoria',
    title: '',
    description: 'Bochecha com bochecha, numa câmera digital.',
    bmo: ['Foi uma noite normal.', 'Mesmo assim, alguém guardou.'],
    unlock: { kind: 'memory', id: 'uba_night' },
    at: { x: 300, y: 270 },
    link: { kind: 'memory', id: 'uba_night' },
  },
  {
    id: 'piada_67',
    category: 'experiencia',
    title: '67%',
    description: '"Quão bêbado você está?" Uma piada interna.',
    bmo: ['O único número que BMO entendeu.', 'BMO não entendeu.'],
    unlock: { kind: 'event', id: SIXTY_SEVEN.event },
    at: { x: 200, y: 262 },
  },
  {
    id: 'amigos_uba',
    category: 'pessoa',
    title: 'Amigos do UBA',
    description: 'Estudantes e amigos ao redor de uma mesa.',
    bmo: ['Todos mentiram um pouco.', 'Ninguém levantou da mesa.'],
    unlock: { kind: 'event', id: IMPOSTOR_EVENTS.played },
    at: { x: 300, y: 220 },
  },
  // Friends (owner's decision, 2026-12-26): Gi and Annie near Babi, Vic and Belly near Luís.
  {
    id: 'gi',
    category: 'pessoa',
    title: 'Gi',
    description: 'Amiga da Princesa Babi. Divide o apartamento com ela e ama twenty one pilots.',
    bmo: ['A Siena é dela.', 'BMO acha que a Siena discorda.'],
    unlock: { kind: 'event', id: FRIEND_EVENTS.gi },
    at: { x: 425, y: 168 },
  },
  {
    id: 'annie',
    category: 'pessoa',
    title: 'Annie',
    description: 'Amiga da Princesa Babi. Sempre chama para rachar um litrão.',
    bmo: ['Rachar: dividir em partes iguais.', 'BMO anotou.'],
    unlock: { kind: 'event', id: FRIEND_EVENTS.annie },
    at: { x: 335, y: 195 },
  },
  {
    id: 'vic',
    category: 'pessoa',
    title: 'Vic',
    description: 'Amiga do Guerreiro Luís, das conversas na frente das 40s. Chama ele de primo.',
    bmo: ['Primo não é parente.', 'BMO verificou.'],
    unlock: { kind: 'event', id: FRIEND_EVENTS.vic },
    at: { x: 172, y: 180 },
  },
  {
    id: 'belly',
    category: 'pessoa',
    title: 'Belly',
    description: 'Amiga do Guerreiro Luís, das conversas na frente das 40s.',
    bmo: [
      'Fica aqui fora com a gente.',
      'BMO não vai contar para ninguém.',
      'Na agenda dela, o Guerreiro Luís se chama Carlos Alberto. BMO aprova o disfarce.',
    ],
    unlock: { kind: 'event', id: FRIEND_EVENTS.belly },
    at: { x: 100, y: 140 },
  },
  {
    id: 'jantar',
    category: 'experiencia',
    title: 'Um jantar dividido',
    description: 'Luís cozinhou. Os dois comeram juntos.',
    bmo: ['A comida acabou.', 'Mas alguma coisa aconteceu que não acabou junto com ela.'],
    unlock: { kind: 'event', id: 'shared_meal_first' },
    at: { x: 245, y: 185 },
  },

  // UNESP (bottom right)
  {
    id: 'unesp',
    category: 'lugar',
    title: 'UNESP',
    description: 'Salas de aula, murais e uma biblioteca grande demais.',
    bmo: ['BMO detectou uma inconsistência perto das 40s.', 'BMO vai investigar depois.'],
    unlock: UNESP_VISITED,
    at: { x: 410, y: 255 },
  },
  {
    id: 'biblioteca',
    category: 'lugar',
    title: 'Biblioteca da UNESP',
    description: 'Estantes até o teto e um silêncio que faz barulho.',
    bmo: ['BMO tentou indexar tudo.', 'Algumas estantes não aparecem no índice.'],
    unlock: { kind: 'location', id: 'unesp_library' },
    at: { x: 455, y: 240 },
  },
  // O Significado Perdido (unesp/meaning.ts): optional, from the dungeon's gallery.
  {
    id: 'significado_perdido',
    category: 'objeto',
    title: 'O livro sem a última página',
    description:
      'Um livro num pedestal da biblioteca proibida. A última página só se escreveu depois.',
    bmo: [
      'Uma chave, uma fotografia e um disco continuavam iguais.',
      'O que mudou não estava dentro deles.',
    ],
    unlock: { kind: 'event', id: 'significado_perdido' },
    at: { x: 456, y: 272 },
  },
  // O desenho que antecedeu a descoberta (unesp/enchiridion.ts): Chapter VI. Two records Luís
  // connects himself, and what that connection turned out to be.
  {
    id: 'enchiridion_ilustracao',
    category: 'arte',
    title: 'Enchiridion: ilustração incompleta',
    description:
      'Uma folha presa na contracapa de um livro fora do catálogo. Uma criatura de chifres, sem rosto.',
    bmo: ['Alguém apagou o rosto.', 'Mas não conseguiu apagar os chifres.'],
    unlock: { kind: 'event', id: 'enchiridion_ilustracao' },
    at: { x: 420, y: 212 },
  },
  {
    id: 'mural_aragaios',
    category: 'arte',
    title: 'Mural das 40s: @aragaios',
    description: 'Uma caveira de chifres pintada no concreto, perto das 40s. Assinada por Luís.',
    bmo: ['O artista e o pesquisador são a mesma pessoa.', 'BMO ainda está processando isso.'],
    unlock: { kind: 'event', id: 'mural_registrado' },
    at: { x: 362, y: 248 },
  },
  {
    id: 'desenho_antecedeu',
    category: 'experiencia',
    title: 'O desenho que antecedeu a descoberta',
    description:
      'Uma imagem incompleta em um livro antigo encontrou sua outra parte em um desenho nas 40s. Talvez alguns conhecimentos existam em mais de um lugar.',
    bmo: ['O desenho não estava perdido.', 'Só estava em outro lugar.'],
    unlock: { kind: 'event', id: 'desenho_antecedeu' },
    at: { x: 395, y: 228 },
  },
  // Records the cross-system discoveries leave (docs/discoveries.md, Milestone 5). They are
  // what happened; no connection comes with them: any line to them is Luís's own hypothesis.
  {
    id: 'goethe_de_papel',
    category: 'objeto',
    title: 'Goethe de papel',
    description:
      'Um guia ilustrado na Biblioteca da UNESP. O homem de pedra também mora num livro.',
    bmo: ['BMO conferiu: é o mesmo homem.', 'Em papel, ele cabe numa estante.'],
    unlock: { kind: 'event', id: 'descoberta_goethe_de_papel' },
    at: { x: 245, y: 25 },
  },
  {
    id: 'esconderijo_sirius',
    category: 'objeto',
    title: 'O esconderijo do Sirius',
    description:
      'Embaixo da estante do Golden Park: um ratinho de brinquedo, um elástico de cabelo e uma tampinha.',
    bmo: ['Caso encerrado.', 'O suspeito continua em liberdade.'],
    unlock: { kind: 'event', id: 'descoberta_sirius_esconderijo' },
    at: { x: 435, y: 45 },
    link: { kind: 'cat', id: 'sirius' },
  },
  {
    id: 'blefe_tribunal',
    category: 'experiencia',
    title: 'Uma estratégia de blefe',
    description:
      'No julgamento do Théâtre des Vampires, Luís reconheceu um padrão da mesa do Impostor.',
    bmo: ['Uma mesa de bar e um tribunal.', 'BMO ainda procura diferenças suficientes.'],
    unlock: { kind: 'event', id: 'descoberta_teatro_blefe' },
    at: { x: 82, y: 278 },
  },
  {
    id: 'musica_reconhecida',
    category: 'musica',
    title: 'Uma música reconhecida',
    description: 'Luís mostrou um disco, e alguém conhecia a música.',
    bmo: ['A música já era do Luís.', 'Agora também é de quem a reconheceu.'],
    unlock: {
      kind: 'any',
      of: RECOGNIZED_RECORD_EVENTS.map((id) => ({ kind: 'event', id }) as const),
    },
    at: { x: 215, y: 225 },
  },
];

// --- connections ---------------------------------------------------------------------------

export const CONNECTION_LABELS = {
  lugar: 'Um lugar compartilhado',
  lembranca: 'Uma lembrança',
  presente: 'Um presente',
  experiencia: 'Uma experiência',
  descoberta: 'Uma descoberta',
  companhia: 'Uma companhia',
  criacao: 'Uma criação',
  piada: 'Uma piada interna',
  representacao: 'Uma representação',
  amizade: 'Uma amizade',
} as const;
export type ConnectionLabel = keyof typeof CONNECTION_LABELS;

export interface ConnectionDefinition {
  id: string;
  a: string;
  b: string;
  label: ConnectionLabel;
  /** Extra condition besides both nodes being discovered. */
  requires?: NodeUnlock;
}

const c = (
  a: string,
  b: string,
  label: ConnectionLabel,
  requires?: NodeUnlock,
): ConnectionDefinition => ({ id: `${a}__${b}`, a, b, label, ...(requires ? { requires } : {}) });

export const CONNECTIONS: readonly ConnectionDefinition[] = [
  c('luis', 'up_club', 'lugar'),
  c('fenomeno_001', 'luis', 'descoberta'),
  c('fenomeno_001', 'tocheco', 'companhia'),
  c('fenomeno_001', 'virgilio', 'companhia'),
  c('tocheco', 'up_club', 'lugar'),
  c('virgilio', 'up_club', 'lugar'),
  c('mem_mirror_photo', 'up_club', 'lembranca'),
  c('mem_shower_song', 'luis', 'criacao'),
  c('babi', 'luis', 'companhia', { kind: 'event', id: STORY.babiCall }),
  c('babi', 'golden_park', 'lugar'),
  c('sirius', 'golden_park', 'lugar'),
  c('siena', 'golden_park', 'lugar'),
  c('sirius', 'babi', 'companhia'),
  c('sirius', 'luis', 'companhia'),
  c('mem_klimt_fan', 'golden_park', 'lembranca'),
  c('mem_klimt_fan', 'villa_borghese', 'presente'),
  c('mem_beijo_tabaco', 'up_club', 'lembranca'),
  c('mem_beijo_tabaco', 'luis', 'presente'),
  c('mem_beijo_tabaco', 'babi', 'presente'),
  c('mem_beijo_tabaco', 'mem_klimt_fan', 'presente'),
  c('mem_cabaret', 'golden_park', 'lembranca'),
  c('mem_cabaret', 'luis', 'presente'),
  c('mem_cabaret', 'babi', 'presente'),
  c('mem_date', 'peruano', 'lembranca'),
  c('mem_date', 'babi', 'experiencia'),
  c('mem_date', 'luis', 'experiencia'),
  c('mem_goethe', 'villa_borghese', 'lembranca'),
  c('mem_goethe', 'record_lover', 'experiencia'),
  c('record_lover', 'golden_park', 'lugar'),
  c('mem_villa_map', 'villa_borghese', 'lembranca'),
  c('carbonara', 'villa_borghese', 'descoberta'),
  c('carbonara', 'jantar', 'experiencia'),
  c('jantar', 'luis', 'experiencia'),
  c('jantar', 'babi', 'experiencia'),
  c('mem_uba_night', 'uba', 'lembranca'),
  c('mem_uba_night', 'babi', 'experiencia'),
  c('mem_uba_night', 'luis', 'experiencia'),
  // "Consumir com cautela" (bible §8)
  c('musica_sem_nome', 'villa_borghese', 'lugar'),
  c('musica_sem_nome', 'luis', 'experiencia'),
  c('musica_sem_nome', 'babi', 'descoberta'),
  c('vinho_tenda', 'villa_borghese', 'lugar'),
  c('vinho_tenda', 'luis', 'experiencia'),
  c('vinho_tenda', 'babi', 'experiencia'),
  c('vinho_tenda', 'musica_sem_nome', 'experiencia'),
  c('vinho_tenda', 'mem_goethe', 'experiencia'),
  // 67% (bible §9.1)
  c('piada_67', 'uba', 'lugar'),
  c('piada_67', 'luis', 'piada'),
  c('piada_67', 'babi', 'piada'),
  // The carbonara (bible §9.2)
  c('carbonara_luis', 'carbonara', 'criacao'),
  c('carbonara_luis', 'luis', 'criacao'),
  c('carbonara_luis', 'babi', 'presente'),
  c('carbonara_luis', 'up_club', 'lugar'),
  // Added with the Hipóteses Cartográficas (docs/cartography.md). BMO, the theatre and the
  // chef's recipe start alone on purpose: what they connect to is for Luís to draw.
  c('um_disco', 'golden_park', 'lugar'),
  c('uma_danca', 'babi', 'experiencia'),
  c('uma_danca', 'luis', 'experiencia'),
  c('amigos_uba', 'uba', 'lugar'),
  c('amigos_uba', 'babi', 'companhia'),
  c('gi', 'babi', 'amizade'),
  c('gi', 'golden_park', 'lugar'),
  c('gi', 'siena', 'companhia'),
  c('annie', 'babi', 'amizade'),
  c('annie', 'uba', 'lugar'),
  c('vic', 'luis', 'amizade'),
  c('belly', 'luis', 'amizade'),
  c('vic', 'belly', 'amizade'),
  c('vic', 'unesp', 'lugar'),
  c('belly', 'unesp', 'lugar'),
  c('biblioteca', 'unesp', 'lugar'),
  // O Significado Perdido (unesp/meaning.ts)
  c('significado_perdido', 'biblioteca', 'descoberta'),
  // O desenho que antecedeu a descoberta: the line Luís draws becomes this one.
  c('enchiridion_ilustracao', 'biblioteca', 'lugar'),
  c('mural_aragaios', 'unesp', 'lugar'),
  c('mural_aragaios', 'luis', 'criacao'),
  c('enchiridion_ilustracao', 'mural_aragaios', 'representacao', {
    kind: 'event',
    id: 'desenho_antecedeu',
  }),
  c('desenho_antecedeu', 'enchiridion_ilustracao', 'descoberta'),
  c('desenho_antecedeu', 'mural_aragaios', 'descoberta'),
];
