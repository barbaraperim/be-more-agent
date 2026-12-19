import type { AchievementId } from '../state/save';
import { LESTAT } from '../uba/content';
import { discoveryEvent, type DiscoveryDefinition } from './model';

/**
 * Every cross-system interaction (docs/discoveries.md), by spot. Lines were written by the
 * game (original, never quotes from books or films) and never put words in real people's
 * mouths: only Lestat, BMO, Luís and the theatre's cast speak here.
 */

/** The spots: where a scene asks the layer for something extra. */
export const SPOTS = {
  /** Act III, round 2 ("A responsabilidade de Armand"): an extra option. */
  theatreArmand: 'theatre_round_armand',
  /** Lestat's first line at the Impostor table (he sits there for a vampire Luís). */
  impostorLestat: 'impostor_lestat_entrance',
  /** Lestat under the string lights: his first talk of a visit, once Luís has the ticket. */
  ubaLestat: 'uba_lestat_first_talk',
  /** A UBA patron's first talk of a visit (before their outfit reaction). `npc`: the role. */
  ubaPatron: 'uba_patron_first_talk',
  /** The Peruvian chef, before his menu (once the kitchen is open). */
  peruChef: 'peru_chef_greeting',
  /** The UNESP librarian, before her menu. */
  libraryLibrarian: 'library_librarian',
  /** After "Observar" on a cat, in any home. */
  catObserve: 'cat_observe',
  /** "Mostrar um disco": the listener's reaction (`npc` and `showing`). */
  showRecord: 'show_record',
  /** The Peruvian chef's "Conversar", before his small talk. */
  peruChefTalk: 'peru_chef_talk',
  /** The theatre's dressing-room mirror, after Luís's lines. */
  theatreMirror: 'theatre_mirror',
  /** Goethe's statue in the Villa Borghese, after its description. */
  goethe: 'goethe_statue',
  /** After "Fazer carinho" on a cat (when no memory opened). `npc`: the cat, `near`. */
  catPet: 'cat_pet',
  /** Babi's bookshelf: an extra option in its menu. */
  babiBookshelf: 'babi_bookshelf',
  /** Luís's balcony: an extra option in its menu. */
  luisBalcony: 'luis_balcony',
  /** The Peruvian restaurant's date table, before its menu. */
  peruDateTable: 'peru_date_table',
  /** The Théâtre des Vampires' door and poster (overworld), before its menu. */
  theatreDoor: 'theatre_door',
  /** A dungeon object, after its description. `npc`: `inscricao_entrada`, `statue`, `banner`. */
  dungeonObject: 'dungeon_object',
  /**
   * Arriving somewhere, when no story scene plays: BMO's organic hints (`scene` says where).
   * At most one per visit.
   */
  arrival: 'arrival',
} as const;

/** Default names for the speaker keys (a scene may pass its own, e.g. `npc`). */
export const DISCOVERY_SPEAKERS: Readonly<Record<string, string>> = {
  bmo: 'BMO',
  luis: 'Luís',
  lestat: 'Lestat de Lioncourt',
};

/** "Mostrar um disco" (the menus and Luís's line). */
export const RECORD_SHOW = {
  option: 'Mostrar um disco',
  title: 'Qual disco?',
  back: 'Voltar',
  luis: (title: string) => `Olha esse disco: ${title}.`,
} as const;

/** Who has an opinion on records: their key in the definitions (`npc`). */
export const RECORD_LISTENERS = [
  'lestat',
  'musician',
  'artist',
  'vampire_fan',
  'librarian',
] as const;

/** The first meal served at a UBA table (discoveries/meals.ts). */
export const UBA_MEAL_EVENT = 'descoberta_uba_mesa_refeicao';

/** "Servir uma refeição" at a UBA table: BMO, then each student at the table. (game) */
export const UBA_MEAL = {
  option: 'Servir uma refeição',
  title: 'Qual prato?',
  back: 'Voltar',
  bmo: [
    'BMO identificou uma situação de emergência nutricional.',
    'Estas pessoas estão sobrevivendo de cerveja e discussões filosóficas.',
  ],
  served: (dish: string) => `Luís coloca ${dish} no meio da mesa.`,
  /** Each student at the table, one line (fictional people). */
  reactions: {
    philosopher: 'Comida de verdade? Isso muda toda a minha ontologia.',
    psychologist: 'Um gesto de cuidado coletivo. Vou anotar. Para a pesquisa, claro.',
    artist: 'Espera, deixa eu desenhar antes. Pronto. Agora sim.',
    engineer: 'As porções estão divididas com uma precisão aceitável. Aprovado.',
    musician: 'Isso merece uma música. Depois da segunda garfada.',
    pool_player: 'Valeu! Isso conta como jogada?',
    sleepy: 'Eu acordei. Por isso, eu acordo.',
    vampire_fan: 'Tem alho? Pergunto por motivos pessoais.',
    bartender: 'Cozinha própria no meu balcão? Hoje passa.',
  } as Readonly<Record<string, string>>,
  /** Nobody seated near Luís. */
  empty: 'Não tem ninguém nesta mesa para dividir.',
  after: 'BMO registra: a mesa ficou em silêncio por quatro segundos. Um recorde.',
} as const;

/** Thirty minutes: an identity greeting (outfit, worn title) is not said in every talk. */
const GREETING_COOLDOWN = { cooldownMs: 30 * 60 * 1000 };

/** The trial's option opened by the Carta da Desconfiança (its id, read by the chain). */
export const BLUFF_ID = 'teatro_blefe';

export const DISCOVERIES: readonly DiscoveryDefinition[] = [
  // --- Cadeia A: Conhecimentos suspeitos ---------------------------------------------------
  // Impostor (won) → Carta da Desconfiança (inventory) → a question in the trial → Lestat
  // remembers it at the UBA and at the table.
  {
    id: BLUFF_ID,
    at: SPOTS.theatreArmand,
    kind: 'crossed',
    when: [{ item: 'carta_desconfianca' }],
    priority: 10,
    // Picked on purpose, once per trial (theatre/model.ts `Trial.recognizeBluff`); its event
    // is recorded when the show ends, never before.
    repeat: 'always',
    label: 'Reconhecer uma estratégia de blefe',
    lines: [
      { who: 'narrator', text: 'A Carta da Desconfiança pesa no bolso do casaco.' },
      { who: 'bmo', text: 'Guerreiro, BMO reconhece este padrão.' },
      {
        who: 'bmo',
        text: 'No Impostor, quem não sabe a palavra fica quieto e espera os outros falarem primeiro.',
      },
      { who: 'bmo', text: 'Talvez esteja acontecendo algo parecido.' },
      { who: 'luis', text: 'Armand. Você não participou de nada, mas estava em todas as cenas.' },
      { who: 'armand', text: 'Observar não é participar.' },
      { who: 'luis', text: 'Na mesa do UBA, é exatamente assim que o impostor joga.' },
      { who: 'lestat', text: 'Mon cher, estamos em um tribunal, não em uma mesa de bar.' },
      { who: 'bmo', text: 'BMO não encontrou diferenças suficientes.' },
    ],
  },
  {
    id: 'uba_lestat_blefe',
    at: SPOTS.ubaLestat,
    kind: 'chain',
    when: [{ event: discoveryEvent(BLUFF_ID) }],
    priority: 30,
    repeat: 'once',
    lines: [
      { who: 'lestat', text: 'Armand mandou dizer que não ficou ofendido. Ou seja: ficou muito.' },
      {
        who: 'lestat',
        text: 'Truques de taverna num tribunal, mon cher. Eu teria aplaudido de pé.',
      },
      { who: 'lestat', text: 'Se quiser praticar, a mesa de cartas está logo ali.' },
    ],
  },
  {
    id: 'impostor_lestat_blefe',
    at: SPOTS.impostorLestat,
    kind: 'chain',
    when: [{ event: discoveryEvent(BLUFF_ID) }],
    priority: 30,
    repeat: 'once',
    lines: [
      { who: 'lestat', text: 'Então foi nesta mesa que você aprendeu a desmascarar vampiros.' },
      { who: 'lestat', text: 'Agora quero ver se sabe mentir com a mesma elegância.' },
      { who: 'bmo', text: 'BMO recomenda que todos mantenham suas cartas sob vigilância.' },
    ],
  },
  // --- After the show, without the Carta's question: by the ending reached. -------------------
  {
    id: 'impostor_lestat_meu_nome',
    at: SPOTS.impostorLestat,
    kind: 'contextual',
    when: [{ theatreEnding: 'meu_nome' }, { not: { event: discoveryEvent(BLUFF_ID) } }],
    priority: 22,
    repeat: 'once',
    lines: [
      { who: 'lestat', text: 'Luís, não é? Eu lembro. Você deixou meu palco vazio.' },
      { who: 'lestat', text: 'Vamos ver se mente melhor do que improvisa.' },
    ],
  },
  {
    id: 'impostor_lestat_rebeliao',
    at: SPOTS.impostorLestat,
    kind: 'contextual',
    when: [{ theatreEnding: 'rebeliao' }, { not: { event: discoveryEvent(BLUFF_ID) } }],
    priority: 21,
    repeat: 'once',
    lines: [
      { who: 'lestat', text: 'Minhas atrizes fugiram pela saída de emergência. Que final.' },
      { who: 'lestat', text: 'Esta noite, mon cher, a chave fica comigo.' },
    ],
  },
  {
    id: 'impostor_lestat_pos_teatro',
    at: SPOTS.impostorLestat,
    kind: 'contextual',
    when: [
      { theatreEnding: 'any' },
      {
        not: {
          any: [
            { event: discoveryEvent(BLUFF_ID) },
            { event: discoveryEvent('impostor_lestat_meu_nome') },
            { event: discoveryEvent('impostor_lestat_rebeliao') },
          ],
        },
      },
    ],
    priority: 20,
    repeat: 'once',
    lines: [
      {
        who: 'lestat',
        text: 'Depois do nosso pequeno espetáculo, espero que você tenha aprendido a mentir com mais elegância.',
      },
      { who: 'bmo', text: 'BMO recomenda que todos mantenham suas cartas sob vigilância.' },
    ],
  },
  {
    id: 'impostor_lestat_louis',
    at: SPOTS.impostorLestat,
    kind: 'contextual',
    when: [{ outfit: 'louis' }],
    priority: 10,
    repeat: 'visit',
    lines: [
      { who: 'lestat', text: 'Louis numa mesa de cartas. Paris jamais acreditaria.' },
      { who: 'lestat', text: 'Tente não confessar tudo antes da segunda rodada.' },
    ],
  },

  // --- Milestone 2: titles and outfits recognized by the world ------------------------------
  // Lestat, first talk of a visit once Luís has the ticket. The trial's bluff comes first.
  {
    id: 'uba_lestat_titulos',
    at: SPOTS.ubaLestat,
    kind: 'contextual',
    // A warrior (the Lich), an investigator (the theatre's evidence or the dungeon's safe) and
    // a liar (the Impostor).
    when: [
      { title: 'cacador_de_lich' },
      { title: 'guerreiro_moral_duvidosa' },
      {
        any: [
          { title: 'meu_nome_e_luis' },
          { title: 'critico_de_teatro' },
          { title: 'arquivista_proibido' },
        ],
      },
    ],
    priority: 20,
    repeat: 'once',
    lines: [
      { who: 'lestat', text: 'Um guerreiro, um investigador e um mentiroso.' },
      { who: 'lestat', text: 'Mon cher, você está se tornando uma pessoa interessante.' },
    ],
  },
  // The title Luís wears (uba/content.ts LESTAT.aboutTitle): once each.
  ...(Object.entries(LESTAT.aboutTitle) as [AchievementId, string][]).map(
    ([title, text]): DiscoveryDefinition => ({
      id: `uba_lestat_titulo_${title}`,
      at: SPOTS.ubaLestat,
      kind: 'contextual',
      when: [{ wearing: title }],
      priority: 10,
      repeat: 'once',
      lines: [{ who: 'lestat', text }],
    }),
  ),
  // UBA patrons, first talk of a visit: the Impostor's titles, worn (once per visit, at most).
  {
    id: 'uba_titulo_moral_duvidosa',
    at: SPOTS.ubaPatron,
    kind: 'contextual',
    when: [{ wearing: 'guerreiro_moral_duvidosa' }],
    priority: 20,
    repeat: 'visit',
    lines: [
      { who: 'npc', text: 'Ah, você é o famoso Guerreiro de Moral Duvidosa.' },
      { who: 'npc', text: 'Vou manter minhas cartas longe de você.' },
      { who: 'bmo', text: 'BMO confirma que o guerreiro possui qualificações questionáveis.' },
    ],
  },
  {
    id: 'uba_titulo_mentira_honesta',
    at: SPOTS.ubaPatron,
    kind: 'contextual',
    when: [{ wearing: 'mestre_mentira_honesta' }],
    priority: 20,
    repeat: 'visit',
    lines: [
      { who: 'npc', text: 'Mestre da Mentira Honesta? Isso é um elogio ou uma confissão?' },
      { who: 'bmo', text: 'BMO prefere não responder. Por motivos estratégicos.' },
    ],
  },
  // The vampire fan heard about the theatre (once).
  {
    id: 'uba_fa_teatro',
    at: SPOTS.ubaPatron,
    kind: 'contextual',
    when: [{ npc: 'vampire_fan' }, { theatreEnding: 'any' }],
    priority: 30,
    repeat: 'once',
    lines: [
      { who: 'npc', text: 'Espera. Você esteve no Théâtre des Vampires? Ele existe mesmo?' },
      {
        who: 'npc',
        text: 'Dizem que lá dentro ninguém sabe onde termina a peça e começa o julgamento.',
      },
      { who: 'bmo', text: 'BMO confirma. BMO também não sabia.' },
    ],
  },
  // The Peruvian chef, before his menu.
  {
    id: 'chef_concorrente',
    at: SPOTS.peruChef,
    kind: 'contextual',
    when: [{ wearing: 'chef_de_lima' }],
    priority: 20,
    repeat: GREETING_COOLDOWN,
    lines: [
      { who: 'npc', text: 'Ah, finalmente! Meu concorrente chegou.' },
      { who: 'npc', text: 'Espero que não esteja planejando abrir um restaurante.' },
    ],
  },
  {
    id: 'chef_espada',
    at: SPOTS.peruChef,
    kind: 'contextual',
    when: [{ outfit: 'finn' }],
    priority: 10,
    repeat: 'once',
    lines: [{ who: 'npc', text: 'Espero que saiba manejar uma faca tão bem quanto essa espada.' }],
  },
  // The UNESP librarian, to a vampire.
  {
    id: 'bibliotecaria_vampiro',
    at: SPOTS.libraryLibrarian,
    kind: 'contextual',
    when: [{ trait: 'vampire' }],
    priority: 10,
    repeat: GREETING_COOLDOWN,
    lines: [
      {
        who: 'npc',
        text: 'Não importa há quantos séculos você esteja vivo. O prazo de devolução continua sendo de quinze dias.',
      },
    ],
  },
  // A vampire watching a cat.
  {
    id: 'gato_seres_noturnos',
    at: SPOTS.catObserve,
    kind: 'contextual',
    when: [{ trait: 'vampire' }],
    priority: 10,
    repeat: GREETING_COOLDOWN,
    lines: [
      { who: 'bmo', text: 'BMO identificou dois seres noturnos.' },
      { who: 'bmo', text: 'Apenas um deles possui autorização para subir nos móveis.' },
    ],
  },

  // --- Milestone 3: records shown to someone ("Mostrar um disco") -------------------------
  // A special reaction is once (its event remembers it); then the listener's usual one.
  // Cadeia C: the musician knows who hums Cabaret; Lestat, shown it afterwards, says more.
  {
    id: 'disco_lestat_cabaret_musico',
    at: SPOTS.showRecord,
    kind: 'chain',
    // After his own Cabaret line (never repeated) and the musician's tip.
    when: [
      { npc: 'lestat' },
      { showing: 'cabaret' },
      { event: discoveryEvent('disco_lestat_cabaret') },
      { event: discoveryEvent('disco_musico_cabaret') },
    ],
    priority: 30,
    repeat: 'once',
    lines: [
      { who: 'lestat', text: 'Cabaret de novo, mon cher?' },
      { who: 'lestat', text: 'O músico do pátio contou que eu cantarolo isso? Que indiscreto.' },
      { who: 'lestat', text: 'Eu vi a estreia, sabe. Não vou dizer em que século.' },
      { who: 'bmo', text: 'BMO calculou. BMO prefere não dizer também.' },
    ],
  },
  {
    id: 'disco_lestat_cabaret',
    at: SPOTS.showRecord,
    kind: 'crossed',
    when: [{ npc: 'lestat' }, { showing: 'cabaret' }],
    priority: 20,
    repeat: 'once',
    lines: [
      { who: 'lestat', text: 'Finalmente, mon cher. Um pouco de cultura.' },
      {
        who: 'lestat',
        text: 'Começava a acreditar que esta cidade havia sido amaldiçoada pelo mau gosto.',
      },
    ],
  },
  {
    id: 'disco_lestat_hamilton',
    at: SPOTS.showRecord,
    kind: 'crossed',
    when: [{ npc: 'lestat' }, { showing: 'youll_be_back' }],
    priority: 20,
    repeat: 'once',
    lines: [
      {
        who: 'lestat',
        text: 'Um rei que ameaça cantando, com toda a doçura. Eu entendo esse homem.',
      },
    ],
  },
  {
    id: 'disco_lestat_rocky',
    at: SPOTS.showRecord,
    kind: 'crossed',
    when: [{ npc: 'lestat' }, { showing: 'science_fiction_double_feature' }],
    priority: 20,
    repeat: 'once',
    lines: [
      {
        who: 'lestat',
        text: 'Uma sessão dupla! Eu ia de capa. Todo mundo achava que era fantasia.',
      },
    ],
  },
  {
    id: 'disco_lestat_lithium',
    at: SPOTS.showRecord,
    kind: 'crossed',
    when: [{ npc: 'lestat' }, { showing: 'lithium' }],
    priority: 20,
    repeat: 'once',
    lines: [{ who: 'lestat', text: 'Barulhento, melancólico e despenteado. Quase francês.' }],
  },
  {
    id: 'disco_lestat',
    at: SPOTS.showRecord,
    kind: 'contextual',
    when: [{ npc: 'lestat' }],
    priority: 0,
    repeat: 'always',
    lines: [{ who: 'lestat', text: '{disco}? A eternidade tem espaço para quase tudo, mon cher.' }],
  },
  {
    id: 'disco_musico_cabaret',
    at: SPOTS.showRecord,
    kind: 'chain',
    when: [{ npc: 'musician' }, { showing: 'cabaret' }],
    priority: 20,
    repeat: 'once',
    lines: [
      {
        who: 'npc',
        text: 'Cabaret? Tem um vampiro loiro aqui no pátio que vive cantarolando isso.',
      },
      { who: 'npc', text: 'Ele só aparece quando alguém chega vestido para a ocasião.' },
    ],
  },
  {
    id: 'disco_musico_lover',
    at: SPOTS.showRecord,
    kind: 'crossed',
    when: [{ npc: 'musician' }, { showing: 'lover_you_shouldve_come_over' }],
    priority: 20,
    repeat: 'once',
    lines: [
      { who: 'npc', text: 'Essa música é uma aula de respiração. Eu desisti no segundo verso.' },
    ],
  },
  {
    id: 'disco_musico_uba',
    at: SPOTS.showRecord,
    kind: 'crossed',
    when: [{ npc: 'musician' }, { showing: 'noites_na_uba' }],
    priority: 20,
    repeat: 'once',
    lines: [{ who: 'npc', text: 'É o som da nossa caixinha! Alguém prensou isso em vinil?!' }],
  },
  {
    id: 'disco_musico',
    at: SPOTS.showRecord,
    kind: 'contextual',
    when: [{ npc: 'musician' }],
    priority: 0,
    repeat: 'always',
    lines: [{ who: 'npc', text: '{disco}. Boa escolha. Me empresta? Brincadeira. Mais ou menos.' }],
  },
  {
    id: 'disco_artista_cabaret',
    at: SPOTS.showRecord,
    kind: 'crossed',
    when: [{ npc: 'artist' }, { showing: 'cabaret' }],
    priority: 20,
    repeat: 'once',
    lines: [
      { who: 'npc', text: 'Espera. Você tem esse disco?' },
      { who: 'npc', text: 'Finalmente alguém nesta cidade com alguma preocupação estética.' },
      { who: 'bmo', text: 'BMO também possui preocupações estéticas.' },
      { who: 'bmo', text: 'BMO escolheu pessoalmente a cor verde.' },
    ],
  },
  {
    id: 'disco_artista',
    at: SPOTS.showRecord,
    kind: 'contextual',
    when: [{ npc: 'artist' }],
    priority: 0,
    repeat: 'always',
    lines: [{ who: 'npc', text: '{disco}. Só a capa já vale o disco.' }],
  },
  {
    id: 'disco_fa_rocky',
    at: SPOTS.showRecord,
    kind: 'crossed',
    when: [{ npc: 'vampire_fan' }, { showing: 'science_fiction_double_feature' }],
    priority: 20,
    repeat: 'once',
    lines: [
      { who: 'npc', text: 'Eu sei a coreografia inteira desse filme. Não me desafie.' },
      { who: 'bmo', text: 'BMO não vai desafiar. BMO não tem joelhos.' },
    ],
  },
  {
    id: 'disco_fa',
    at: SPOTS.showRecord,
    kind: 'contextual',
    when: [{ npc: 'vampire_fan' }],
    priority: 0,
    repeat: 'always',
    lines: [{ who: 'npc', text: '{disco}? Combina com capa preta? Então aprovo.' }],
  },
  {
    id: 'disco_bibliotecaria_lithium',
    at: SPOTS.showRecord,
    kind: 'crossed',
    when: [{ npc: 'librarian' }, { showing: 'lithium' }],
    priority: 20,
    repeat: 'once',
    lines: [{ who: 'npc', text: 'Nirvana. Numa biblioteca. Que coragem.' }],
  },
  {
    id: 'disco_bibliotecaria',
    at: SPOTS.showRecord,
    kind: 'contextual',
    when: [{ npc: 'librarian' }],
    priority: 0,
    repeat: 'always',
    lines: [{ who: 'npc', text: '{disco}. Lindo. Aqui dentro, todo disco toca no volume zero.' }],
  },
  // --- Milestone 3: recipes ------------------------------------------------------------------
  // Cadeia B: the secret carbonara, cooked at home, reaches the chef.
  {
    id: 'chef_carbonara',
    at: SPOTS.peruChefTalk,
    kind: 'chain',
    when: [{ recipeCooked: 'carbonara' }],
    priority: 20,
    repeat: 'once',
    lines: [{ who: 'npc', text: 'Você aprendeu a cozinhar em Roma?' }],
    reply: {
      options: [
        'Tecnicamente, em Bauru.',
        'É uma longa história.',
        'Sou um guerreiro de muitos talentos.',
      ],
      then: [{ who: 'npc', text: 'Desde que você não coloque creme de leite, estamos bem.' }],
    },
  },
  // --- Milestone 3: books that change how Luís reads other places ---------------------------
  {
    id: 'espelho_sem_reflexo',
    at: SPOTS.theatreMirror,
    kind: 'crossed',
    when: [{ bookRead: 'filosofia_vampiros' }],
    priority: 10,
    repeat: 'once',
    lines: [
      { who: 'luis', text: 'O livro da biblioteca dizia que vampiros não têm reflexo.' },
      { who: 'luis', text: 'Então ou eu não sou vampiro, ou esse espelho é cenografia.' },
      { who: 'bmo', text: 'BMO verificou. O espelho é de verdade. O guerreiro também.' },
    ],
  },
  {
    id: 'uba_filosofo_livro',
    at: SPOTS.ubaPatron,
    kind: 'crossed',
    when: [{ npc: 'philosopher' }, { bookRead: 'filosofia_vampiros' }],
    priority: 25,
    repeat: 'once',
    lines: [
      { who: 'npc', text: 'Você leu a Introdução à Filosofia dos Vampiros? A UNESP tem isso?!' },
      {
        who: 'npc',
        text: 'Se a existência precede a essência, o que precede o vampiro? A mordida.',
      },
    ],
  },
  {
    id: 'uba_psicologa_gatos',
    at: SPOTS.ubaPatron,
    kind: 'crossed',
    when: [{ npc: 'psychologist' }, { bookRead: 'entender_gatos' }],
    priority: 25,
    repeat: 'once',
    lines: [
      {
        who: 'npc',
        text: 'Como Entender Gatos, volume I? Dizem que os outros 96 são só o gato te olhando.',
      },
      { who: 'bmo', text: 'BMO leu o volume I. Os gatos não confirmaram nada.' },
    ],
  },
  // Cadeia E: the Goethe book (UNESP, Artes shelf) → the statue in the Villa Borghese.
  {
    id: 'goethe_de_papel',
    at: SPOTS.goethe,
    kind: 'chain',
    when: [{ bookRead: 'goethe_italia' }],
    priority: 10,
    repeat: 'once',
    lines: [
      { who: 'bmo', text: 'BMO reconhece este homem.' },
      { who: 'bmo', text: 'Ele também existe em forma de papel.' },
      { who: 'bmo', text: 'Os humanos possuem métodos estranhos de reprodução.' },
    ],
  },

  // --- Milestone 4: the Catedex as a way to look at the homes -------------------------------
  // Cadeia D: Sirius keeps going back to the bookshelf (observed, once he played) → BMO
  // notices → the bookshelf gets "Olhar embaixo da estante" → his hideout, in the Catedex.
  {
    id: 'sirius_estante_pista',
    at: SPOTS.catObserve,
    kind: 'chain',
    when: [
      { npc: 'sirius' },
      { cat: 'sirius', knows: 'sirius_playful' },
      { any: [{ near: 'bookshelf' }, { cat: 'sirius', knows: 'sirius_rests_bookshelf' }] },
    ],
    priority: 20,
    repeat: 'once',
    lines: [
      { who: 'bmo', text: 'Sirius sempre volta para perto da estante.' },
      { who: 'bmo', text: 'BMO acha que existe alguma coisa lá embaixo.' },
    ],
  },
  {
    id: 'sirius_esconderijo',
    at: SPOTS.babiBookshelf,
    kind: 'chain',
    when: [{ event: 'descoberta_sirius_estante_pista' }],
    priority: 10,
    repeat: 'once',
    label: 'Olhar embaixo da estante',
    lines: [
      { who: 'place', text: 'Luís se abaixa e olha embaixo da estante.' },
      {
        who: 'place',
        text: 'Lá no fundo: um ratinho de brinquedo, um elástico de cabelo e uma tampinha.',
      },
      { who: 'bmo', text: 'BMO encontrou evidências de uma operação criminosa.' },
      { who: 'bmo', text: 'O principal suspeito possui quatro patas.' },
      { who: 'place', text: 'Luís deixa tudo onde estava. O esconderijo é do Sirius.' },
    ],
    catedex: { cat: 'sirius', knowledge: 'sirius_hideout' },
  },
  // Virgílio, once won over, stays under Luís's hand: the experience is the reward.
  {
    id: 'virgilio_fica',
    at: SPOTS.catPet,
    kind: 'contextual',
    when: [{ npc: 'virgilio' }, { cat: 'virgilio', knows: 'virgilio_won_over' }],
    priority: 10,
    repeat: 'once',
    lines: [
      { who: 'npc', text: 'Virgílio não foge.' },
      { who: 'npc', text: 'Ele se encosta na mão de Luís e fica ali, quietinho.' },
      { who: 'bmo', text: 'BMO registra: nenhuma fuga nesta tentativa.' },
      { who: 'bmo', text: 'BMO vai parar de contar.' },
    ],
    catedex: { cat: 'virgilio', knowledge: 'virgilio_stays' },
  },
  // Tocheco's quiet corner on the balcony: an option of its own once Luís saw him rest there.
  {
    id: 'tocheco_cantinho',
    at: SPOTS.luisBalcony,
    kind: 'crossed',
    when: [{ cat: 'tocheco', knows: 'tocheco_rests_balcony' }],
    priority: 20,
    repeat: 'once',
    label: 'Sentar no cantinho do Tocheco',
    lines: [
      { who: 'place', text: 'Luís senta no cantinho onde o Tocheco gosta de ficar.' },
      { who: 'place', text: 'Daqui dá para ouvir a cidade sem precisar responder a ela.' },
      { who: 'bmo', text: 'BMO detecta níveis elevados de tranquilidade.' },
      { who: 'bmo', text: 'O Tocheco já sabia.' },
    ],
    catedex: { cat: 'tocheco', knowledge: 'tocheco_quiet_spot' },
  },
  {
    id: 'tocheco_cantinho_de_novo',
    at: SPOTS.luisBalcony,
    kind: 'crossed',
    when: [{ event: 'descoberta_tocheco_cantinho' }],
    priority: 10,
    repeat: 'always',
    label: 'Sentar no cantinho do Tocheco',
    lines: [
      { who: 'place', text: 'Luís volta para o cantinho do Tocheco. Ninguém tem pressa aqui.' },
    ],
  },
  // --- Milestone 4: places that changed after something happened there ----------------------
  // The date table, on a later visit (the date itself: cartography DATE_NIGHT).
  {
    id: 'mesa_de_novo',
    at: SPOTS.peruDateTable,
    kind: 'contextual',
    when: [{ eventBeforeVisit: 'encontro_peruano' }],
    priority: 10,
    repeat: 'once',
    lines: [
      { who: 'bmo', text: 'Coordenadas idênticas às do registro anterior.' },
      { who: 'bmo', text: 'BMO suspeita que a experiência não seja idêntica.' },
    ],
  },
  // The theatre's poster knows how the last show ended (once per ending).
  {
    id: 'cartaz_tragedia',
    at: SPOTS.theatreDoor,
    kind: 'contextual',
    when: [{ theatreLast: 'tragedia' }],
    priority: 10,
    repeat: 'once',
    lines: [
      {
        who: 'place',
        text: 'Uma faixa nova colada no cartaz: "Sucesso de público. Final trágico garantido."',
      },
      { who: 'bmo', text: 'BMO confirma. Estava garantido.' },
    ],
  },
  {
    id: 'cartaz_rebeliao',
    at: SPOTS.theatreDoor,
    kind: 'contextual',
    when: [{ theatreLast: 'rebeliao' }],
    priority: 10,
    repeat: 'once',
    lines: [
      { who: 'place', text: 'Um canto do cartaz foi arrancado.' },
      { who: 'place', text: 'Escrito à mão: "As atrizes não voltaram para o segundo ato."' },
      { who: 'bmo', text: 'BMO não sabe onde elas estão. BMO acha que estão bem.' },
    ],
  },
  {
    id: 'cartaz_meu_nome',
    at: SPOTS.theatreDoor,
    kind: 'contextual',
    when: [{ theatreLast: 'meu_nome' }],
    priority: 10,
    repeat: 'once',
    lines: [
      { who: 'place', text: 'Alguém riscou "o Vampiro" no cartaz.' },
      { who: 'place', text: 'Agora se lê: "Esta noite: Entrevista com Luís."' },
      { who: 'bmo', text: 'BMO aprova a correção.' },
    ],
  },
  // The dungeon after the Lich: the same objects, read again (nothing that happened changes).
  {
    id: 'inscricao_depois_do_lich',
    at: SPOTS.dungeonObject,
    kind: 'contextual',
    when: [{ npc: 'inscricao_entrada' }, { bossDefeated: 'lich' }],
    priority: 10,
    repeat: 'once',
    lines: [
      { who: 'bmo', text: 'A inscrição continua igual.' },
      { who: 'bmo', text: 'Mas BMO continua lembrando. Então BMO acha que ela está incompleta.' },
    ],
  },
  {
    id: 'estatua_depois_do_lich',
    at: SPOTS.dungeonObject,
    kind: 'contextual',
    when: [{ npc: 'statue' }, { bossDefeated: 'lich' }],
    priority: 10,
    repeat: 'once',
    lines: [
      { who: 'bmo', text: 'Antes, BMO achava que ele tinha parado de escrever.' },
      { who: 'bmo', text: 'Agora BMO acha que ele só está pensando na próxima frase.' },
    ],
  },
  {
    id: 'estandarte_depois_do_lich',
    at: SPOTS.dungeonObject,
    kind: 'contextual',
    when: [{ npc: 'banner' }, { bossDefeated: 'lich' }],
    priority: 10,
    repeat: 'once',
    lines: [
      { who: 'bmo', text: 'O dono do estandarte foi derrotado.' },
      { who: 'bmo', text: 'O estandarte ainda não foi informado.' },
    ],
  },
  // --- Milestone 5: organic hints (brief §15), sparingly: once each, on arrival ------------
  // Cadeia C: Cabaret in the collection, never shown to anyone at the UBA (Lestat is always
  // there and knows it).
  {
    id: 'pista_disco_uba',
    at: SPOTS.arrival,
    kind: 'contextual',
    when: [
      { scene: 'uba_taverna' },
      { record: 'cabaret' },
      { not: { event: 'descoberta_disco_lestat_cabaret' } },
      { not: { event: 'descoberta_disco_musico_cabaret' } },
      { not: { event: 'descoberta_disco_artista_cabaret' } },
    ],
    priority: 10,
    repeat: 'once',
    lines: [
      { who: 'bmo', text: 'BMO suspeita que alguém no UBA reconheceria o disco de Cabaret.' },
    ],
  },
  // Cadeia A: the bluff was recognized in the trial; Lestat has not commented on it yet.
  {
    id: 'pista_lestat_blefe',
    at: SPOTS.arrival,
    kind: 'contextual',
    when: [
      { scene: 'uba_taverna' },
      { eventBeforeVisit: 'descoberta_teatro_blefe' },
      { item: 'ingresso_theatre' },
      { not: { event: 'descoberta_uba_lestat_blefe' } },
      { not: { event: 'descoberta_impostor_lestat_blefe' } },
    ],
    priority: 20,
    repeat: 'once',
    lines: [
      {
        who: 'bmo',
        text: 'Talvez seja interessante conversar novamente com aquele vampiro dramaticamente vestido.',
      },
    ],
  },
  // Cadeia E: the Goethe book was read; the statue has not been seen since.
  {
    id: 'pista_goethe',
    at: SPOTS.arrival,
    kind: 'contextual',
    when: [
      { scene: 'overworld' },
      { visited: 'villa_borghese' },
      { bookRead: 'goethe_italia' },
      { not: { event: 'descoberta_goethe_de_papel' } },
    ],
    priority: 10,
    repeat: 'once',
    lines: [
      {
        who: 'bmo',
        text: 'O guerreiro agora possui conhecimentos que não possuía quando esteve aqui pela última vez.',
      },
    ],
  },
];
