import { BEER_WITH_BABI, PATRON_NAMES } from '../uba/content';
import { SIXTY_SEVEN, WINE_QUEST } from '../cartography/stories';
import type { Callback, Moment, Topic } from './model';

/**
 * Every line of Luís's expressive moments (docs/expression.md), as data. All of it is fiction
 * written by the game (`// (game)` throughout) unless marked [real] or "owner's": the owner can
 * rewrite any of it freely. Nothing here states what the real Luís feels or thinks: the options
 * are ways the player may play the character.
 *
 * Writing rules: options are short (BMO's 5-inch screen), never labelled by tone, never ranked;
 * each gets its own reaction; nobody is hurt by any of them.
 */

const BMO = 'BMO';
const BABI = 'Princesa Babi';
const CHEF = 'Chef';
const LESTAT = 'Lestat';
const NARRATION = '';

// --- Luís and BMO: "Conversar" in BMO's menu ---------------------------------------------------

const BMO_MOMENTS: readonly Moment[] = [
  {
    id: 'bmo_registro',
    speaker: BMO,
    prompt: [
      'BMO precisa atualizar o registro do guerreiro.',
      'Qual é a sua principal habilidade?',
    ],
    options: [
      {
        id: 'espada',
        label: 'Manejar uma espada.',
        reply: ['Clássico. BMO vai escrever "espada" com a letra mais bonita.'],
      },
      {
        id: 'sobreviver',
        label: 'Sobreviver a situações absurdas.',
        reply: ['BMO tem muitas evidências disso.', 'A maioria envolve gatos.'],
      },
      {
        id: 'decisoes',
        label: 'Tomar decisões questionáveis.',
        reply: ['BMO admira a honestidade.', 'BMO vai anotar isso em vermelho.'],
      },
      {
        id: 'bonito',
        label: 'Ser dramaticamente bonito.',
        reply: ['O registro não tinha um campo para isso.', 'BMO criou um campo novo.'],
      },
    ],
    after: ['Registro atualizado. BMO não usa números para guerreiros.'],
    onCancel: 'cancel',
    // The dungeon remembers "decisões questionáveis" (CALLBACKS.decisoes_questionaveis).
    persist: true,
  },
  {
    id: 'bmo_alcool',
    speaker: BMO,
    prompt: [
      'Guerreiro, por que os humanos bebem substâncias que prejudicam sua capacidade de andar?',
    ],
    options: [
      {
        id: 'andar',
        label: 'Porque andar é superestimado.',
        reply: ['BMO não sabia que existiam estilos alternativos de locomoção.'],
      },
      {
        id: 'cultura',
        label: 'É uma experiência cultural.',
        reply: ['BMO registrará o UBA como instituição de pesquisa cultural.'],
      },
      {
        id: 'babi',
        label: 'Pergunte à Princesa Babi.',
        reply: ['BMO suspeita que ela seja parte do problema.'],
      },
      {
        id: 'perguntas',
        label: 'Você pergunta demais, BMO.',
        reply: ['BMO foi projetado para fazer perguntas.', 'Esta é uma limitação de hardware.'],
      },
    ],
    onCancel: 'cancel',
  },
  {
    id: 'bmo_sirius',
    speaker: BMO,
    prompt: ['Guerreiro, Sirius atacou BMO novamente.'],
    options: [
      {
        id: 'gosta',
        label: 'Ele gosta de você.',
        reply: ['BMO considera esta demonstração de afeto tecnicamente questionável.'],
      },
      {
        id: 'defender',
        label: 'Você precisa se defender.',
        reply: ['BMO não possui autorização para declarar guerra aos gatos.'],
      },
      {
        id: 'inocente',
        label: 'Ele é inocente.',
        reply: ['O guerreiro está comprometendo a investigação.'],
      },
    ],
    onCancel: 'cancel',
    // Sirius's next scratch reopens the case (CALLBACKS.sirius_flagrante).
    persist: true,
  },
  {
    id: 'bmo_pergunta',
    speaker: BMO,
    prompt: ['Pode perguntar. BMO está com a bateria cheia de curiosidade.'],
    options: [
      {
        id: 'sonha',
        label: 'Você sonha?',
        reply: ['Às vezes BMO sonha que é uma torradeira.', 'BMO acorda muito aliviado.'],
      },
      {
        id: 'gato',
        label: 'Qual é o seu gato favorito?',
        reply: ['BMO se recusa a escolher.', 'BMO aprendeu isso com você.'],
      },
      {
        id: 'dentro',
        label: 'O que tem dentro de você?',
        reply: [
          'Fios, um jogo de corrida e uma pasta chamada "não abrir".',
          'BMO também não abriu.',
        ],
      },
      {
        id: 'mapa',
        label: 'O mapa já está pronto?',
        reply: ['Quase.', 'BMO diz "quase" desde o começo do projeto.'],
      },
    ],
    onCancel: 'cancel',
  },
];

/** "Mostrar uma coisa ao BMO": one option per item Luís has (built by `showBmoMoment`). */
export const SHOW_BMO = {
  id: 'bmo_mostrar',
  prompt: ['BMO adora ver coisas. O que é?'],
  /** By item id (theatre/items.ts ITEM_CATALOG). */
  reactions: {
    ingresso_theatre: [
      'Um ingresso para um teatro de vampiros.',
      'BMO conferiu: não tem cheiro de alho. Bom sinal.',
    ],
    espadinha_folha: [
      'Uma espada de folha.',
      'BMO mediu o fio: afiado o bastante para cortar dúvidas.',
    ],
    carta_desconfianca: [
      'A Carta da Desconfiança.',
      'BMO desconfia dela.',
      'Então ela está funcionando.',
    ],
    chave_bronze: ['Uma chave.', 'BMO gosta de chaves. São perguntas que já vêm com resposta.'],
    chave_arquivo: ['Uma chave.', 'BMO gosta de chaves. São perguntas que já vêm com resposta.'],
    chave_camara: ['Uma chave com uma caveira.', 'BMO gosta menos desta.'],
  } as Readonly<Record<string, readonly string[]>>,
  fallback: [
    'BMO examinou com muita atenção.',
    'Resultado: é um objeto. BMO vai pensar mais nisso.',
  ],
  back: 'Deixa pra lá',
} as const;

/** BMO's topic that lists Luís's items (hidden while he has none). */
export const SHOW_TOPIC_ID = 'mostrar';

/** BMO's "Conversar" menu. `asks`: BMO wants to ask it (a dot on the icon, never a popup). */
export const BMO_TOPICS: readonly Topic[] = [
  {
    id: 'registro',
    label: 'BMO quer atualizar seu registro',
    moment: 'bmo_registro',
    asks: true,
    when: { projectActive: true },
  },
  {
    id: 'alcool',
    label: 'BMO tem uma pergunta sobre bebidas',
    moment: 'bmo_alcool',
    asks: true,
    when: { anyEvent: [WINE_QUEST.events.wine, SIXTY_SEVEN.event, BEER_WITH_BABI.event] },
  },
  {
    id: 'sirius',
    label: 'BMO quer relatar um incidente',
    moment: 'bmo_sirius',
    asks: true,
    when: { cat: 'sirius' },
  },
  { id: 'pergunta', label: 'Tenho uma pergunta, BMO.', moment: 'bmo_pergunta' },
  // No moment of its own: the scene builds it from Luís's items (`showBmoMoment`).
  { id: SHOW_TOPIC_ID, label: 'Mostrar uma coisa ao BMO' },
  {
    id: 'ficar',
    label: 'Nada, só ficar junto um pouco.',
    speaker: BMO,
    lines: ['BMO também gosta de ficar junto.', '...', 'BMO não registrou nada. Foi de propósito.'],
  },
];

export const BMO_TALK = {
  /** The icon's label in BMO's menu. */
  label: 'Conversar',
  title: 'BMO',
  back: 'Deixa pra lá',
} as const;

// --- Luís starts a conversation with Babi: "Puxar assunto" in her menu ---------------------------

const BABI_MOMENTS: readonly Moment[] = [
  {
    id: 'babi_teoria',
    speaker: BABI,
    prompt: ['Cientificamente fundamentada?'],
    options: [
      { id: 'nao', label: 'Absolutamente não.', reply: ['Então eu quero muito ouvir.'] },
      {
        id: 'evidencias',
        label: 'Ainda estou coletando evidências.',
        reply: ['Me avisa quando a amostra for maior que um.'],
      },
      {
        id: 'discordar',
        label: 'Você vai discordar.',
        reply: ['Ótimo. É assim que se faz ciência.'],
      },
      {
        id: 'bmo',
        label: 'O BMO concorda comigo.',
        reply: [{ speaker: BMO, text: 'BMO não foi consultado.' }, 'Excelente metodologia.'],
      },
    ],
    onCancel: 'cancel',
  },
  {
    id: 'babi_psicologia',
    speaker: BABI,
    prompt: ['Escolhe o tema: sonhos, gatos ou você?'],
    options: [
      {
        id: 'sonhos',
        label: 'Sonhos.',
        reply: [
          'Para Freud, todo sonho realiza um desejo.',
          'Então você deseja muito chegar atrasado na prova.',
        ],
      },
      {
        id: 'gatos',
        label: 'Gatos.',
        reply: [
          'Gato que derruba coisa da mesa está testando se o mundo ainda funciona.',
          'Funciona. Por enquanto.',
        ],
      },
      { id: 'eu', label: 'Eu.', reply: ['Hm. Vou precisar de mais umas quarenta sessões.'] },
      { id: 'nada', label: 'Pensando bem, melhor não.', reply: ['Resistência. Anotado.'] },
    ],
    onCancel: 'cancel',
  },
  {
    id: 'babi_opiniao',
    speaker: BABI,
    prompt: ['Sobre o quê?'],
    options: [
      {
        id: 'roupa',
        label: 'Esta roupa.',
        reply: ['Estratégica. Talvez homoerótica. Ainda estou analisando.'],
      },
      {
        id: 'decisao',
        label: 'Uma decisão questionável.',
        reply: ['Você já tomou ou ainda dá tempo?'],
      },
      {
        id: 'bmo',
        label: 'O BMO.',
        reply: [
          { speaker: BMO, text: 'BMO está ouvindo.' },
          'Minha opinião sobre o BMO é excelente.',
        ],
      },
      {
        id: 'esquece',
        label: 'Esquece, já decidi.',
        reply: ['Então você não queria uma opinião. Queria uma plateia.'],
      },
    ],
    onCancel: 'cancel',
  },
  {
    id: 'babi_estranho',
    speaker: BABI,
    prompt: ['Estranho bom ou estranho de chamar alguém?'],
    options: [
      { id: 'bom', label: 'Estranho bom.', reply: ['Meu tipo favorito. Me mostra depois.'] },
      {
        id: 'chamar',
        label: 'Estranho de chamar alguém.',
        reply: ['Estou aqui. Isso conta como chamar alguém.'],
      },
      {
        id: 'bmo',
        label: 'Estranho tipo o BMO.',
        reply: [{ speaker: BMO, text: 'BMO protesta.' }, 'Então é estranho bom.'],
      },
      {
        id: 'deixa',
        label: '...Deixa pra lá.',
        reply: ['Tá. Mas agora eu vou ficar pensando nisso.'],
      },
    ],
    onCancel: 'cancel',
  },
  {
    // At home (either apartment): what to do first. A reaction only; Luís then does it himself.
    id: 'casa_agora',
    speaker: BABI,
    prompt: ['Hmm. Tenho algumas ideias. Você escolhe.'],
    options: [
      {
        id: 'cozinhar',
        label: 'Cozinhar alguma coisa.',
        reply: ['Você cozinha, eu faço companhia e dou opinião.'],
      },
      {
        id: 'gatos',
        label: 'Brincar com os gatos.',
        reply: ['Cuidado com as marquinhas de amor.'],
      },
      { id: 'disco', label: 'Colocar um disco.', reply: ['Escolhe você. Eu julgo depois.'] },
      {
        id: 'ficar',
        label: 'Ficar aqui mesmo.',
        reply: ['Excelente atividade. Uma das minhas favoritas.'],
      },
    ],
    onCancel: 'cancel',
  },
  {
    // In the Villa Borghese: a subject for the walk (Luís picks it).
    id: 'villa_assunto',
    speaker: BABI,
    prompt: [],
    title: 'Assunto',
    options: [
      {
        id: 'arte',
        label: 'Quem escolhe essas estátuas?',
        reply: ['Alguém muito rico e muito indeciso.'],
      },
      {
        id: 'roma',
        label: 'Roma parece maior por dentro.',
        reply: ['Toda cidade boa é maior por dentro.', 'O BMO que não acredita.'],
      },
      {
        id: 'vinho',
        label: 'Será que vendem vinho aqui?',
        reply: ['Se venderem, que seja com moderação. Pressinto coisas.'],
        when: { notEvents: [WINE_QUEST.events.wine] },
      },
      {
        id: 'vinho_depois',
        label: 'Vinho de tenda, de novo?',
        reply: ['Depende. Você vai conversar com um arbusto de novo?'],
        when: { events: [WINE_QUEST.events.wine] },
      },
      {
        id: 'vampiros',
        label: 'O Goethe era vampiro?',
        reply: ['Viveu oitenta e dois anos e escreveu sobre pactos.', 'Suspeito. Muito suspeito.'],
      },
    ],
    onCancel: 'cancel',
  },
];

export const BABI_TOPICS: readonly Topic[] = [
  { id: 'teoria', label: 'Tenho uma teoria.', moment: 'babi_teoria' },
  { id: 'psicologia', label: 'Me explica algo absurdo de psicologia.', moment: 'babi_psicologia' },
  { id: 'opiniao', label: 'Preciso da sua opinião.', moment: 'babi_opiniao' },
  { id: 'estranho', label: 'Encontrei algo estranho.', moment: 'babi_estranho' },
  {
    id: 'casa',
    label: 'O que a gente faz agora?',
    moment: 'casa_agora',
    when: { scenes: ['luis_apartment_interior', 'babi_apartment_interior'] },
  },
  {
    id: 'villa',
    label: 'Puxar um assunto sobre a Villa',
    moment: 'villa_assunto',
    when: { location: 'villa_borghese' },
  },
  {
    id: 'nada',
    label: 'Nada. Só puxei assunto.',
    speaker: BABI,
    lines: ['Funcionou. Agora estamos conversando.'],
  },
];

export const BABI_CHAT = {
  /** In her menu, after "Conversar". */
  label: 'Puxar assunto',
  back: 'Deixa pra lá',
} as const;

// --- moments inside existing scenes ------------------------------------------------------------

const SCENE_MOMENTS: readonly Moment[] = [
  {
    // Talking to Babi next to the Goethe statue in the Villa (a dialogue hook, once).
    id: 'villa_goethe',
    speaker: BABI,
    prompt: ['Você sabia que existe uma estátua do Goethe exatamente como essa em Roma?'],
    options: [
      {
        id: 'estava',
        label: 'Sim, eu estava lá, inclusive.',
        reply: ['Nossa, que coincidência. Eu também. Será que nos conhecemos?'],
      },
      {
        id: 'impressionar',
        label: 'Quer me impressionar intelectualmente?',
        reply: ['Está funcionando? Posso citar mais três autores.'],
      },
      {
        id: 'vinho',
        label: 'O que será que ele achava de vinho?',
        reply: ['Considerando o estado em que estávamos, provavelmente teria algumas críticas.'],
      },
      {
        id: 'versao',
        label: 'Acho que gosto mais dessa versão de Roma.',
        reply: ['Essa tem a vantagem de não exigir uma passagem internacional.'],
      },
    ],
    onCancel: 'silence',
    once: true,
    // The library's Goethe book remembers "vinho" (CALLBACKS.goethe_vinho).
    persist: true,
  },
  {
    // The chef's first meeting, after his introduction (PeruvianRestaurantScene).
    id: 'peru_chef',
    speaker: CHEF,
    prompt: ['A culinária é uma arte que exige dedicação, precisão e respeito.'],
    options: [
      {
        id: 'guerreiro',
        label: 'Sou um guerreiro. Estou preparado.',
        reply: ['Ótimo. Comece lavando as mãos.'],
      },
      {
        id: 'responsabilidade',
        label: 'Parece muita responsabilidade.',
        reply: ['Finalmente alguém que compreende a gravidade da situação.'],
      },
      {
        id: 'improvisar',
        label: 'E se eu improvisar?',
        reply: ['Então teremos uma experiência científica.'],
      },
      {
        id: 'princesa',
        label: 'A princesa vai gostar?',
        reply: ['Depende. Você pretende seguir a receita?'],
      },
    ],
    onCancel: 'silence',
    silence: ['Um guerreiro de poucas palavras. A cozinha agradece.'],
  },
  {
    // The date table, the "Conversar" after the owner's date conversation.
    id: 'peru_mesa',
    speaker: BABI,
    prompt: [],
    title: 'Conversar',
    options: [
      {
        // [real] Luís said it at the restaurant; Babi's answer is the owner's wording (bible §9.3).
        id: 'poucos_dates',
        label: 'Eu tive poucos dates na vida.',
        reply: ['Nós podemos ter muitos dates!'],
      },
      {
        // Echoes her own line "Ceviche peruano vai MUDAR SUA VIDA. Beware." [real]
        id: 'ceviche',
        label: 'Acho que o ceviche mudou minha vida.',
        reply: ['Eu avisei. Beware.'],
      },
      { id: 'lugar', label: 'Gostei daqui.', reply: ['Eu sabia que você ia gostar.'] },
      {
        id: 'observar',
        label: '(Só olhar o restaurante)',
        reply: [{ speaker: NARRATION, text: 'As lanternas balançam devagar. Ninguém tem pressa.' }],
      },
    ],
    onCancel: 'cancel',
  },
  {
    // Presenting a dish he cooked (any shared meal but the carbonara, which has its own).
    id: 'refeicao_apresentar',
    speaker: BABI,
    prompt: [],
    options: [
      { id: 'fiz', label: 'Eu que fiz!', reply: [] },
      {
        id: 'surpresa',
        label: 'Prato do dia: surpresa.',
        reply: ['Adoro quando o cardápio é misterioso.'],
      },
      {
        id: 'quase',
        label: 'Segui a receita. Quase toda.',
        reply: ['O "quase" é a parte que eu mais quero provar.'],
      },
      {
        id: 'reverencia',
        label: '(Servir com uma reverência)',
        reply: ['Quanta cerimônia. Vou comer com a postura correta.'],
      },
    ],
    onCancel: 'silence',
  },
  {
    // The sofa at Golden Park, seated with Babi: what to talk about, or nothing at all.
    id: 'sofa_conversa',
    speaker: BABI,
    prompt: [],
    title: 'Conversar',
    options: [
      {
        id: 'disco',
        label: 'Sobre esse disco.',
        reply: ['Todo disco desta estante tem uma história. Alguns têm duas.'],
      },
      {
        id: 'sirius',
        label: 'Sobre o Sirius.',
        reply: ['Ele está planejando alguma coisa. Olha a cara dele.'],
      },
      {
        id: 'psicanalise',
        label: 'Sobre psicanálise.',
        reply: ['Você vai se arrepender de ter perguntado.', 'Senta que lá vem Skinner.'],
      },
      {
        id: 'silencio',
        label: '(Ficar em silêncio)',
        reply: [{ speaker: NARRATION, text: 'Os dois ficam ali. Ninguém precisa dizer nada.' }],
      },
    ],
    onCancel: 'cancel',
  },
  {
    // A table of students at the UBA: the first "Conversar" there in a visit.
    id: 'uba_mesa',
    speaker: PATRON_NAMES.philosopher,
    prompt: ['A gente estava discutindo se uma cadeira de plástico tem alma.'],
    options: [
      {
        id: 'provocar',
        label: 'Obviamente não. Ela tem dono.',
        reply: [
          { speaker: PATRON_NAMES.engineer, text: 'Tecnicamente, tem patrimônio.' },
          'Pior ainda.',
        ],
      },
      {
        id: 'aventura',
        label: 'Uma vez um gato me derrotou.',
        reply: [
          { speaker: PATRON_NAMES.psychologist, text: 'E como você se sentiu sobre isso?' },
          'Isso não tem nada a ver com a cadeira. Continue.',
        ],
      },
      {
        id: 'absurdo',
        label: 'E se a alma for de plástico?',
        reply: ['Isso muda tudo.', { speaker: PATRON_NAMES.engineer, text: 'Muda a reciclagem.' }],
      },
      {
        id: 'escutar',
        label: '(Só escutar)',
        reply: ['Viu? Até o guerreiro ficou em silêncio. A questão é séria.'],
      },
    ],
    onCancel: 'silence',
    silence: ['A discussão continua sem ele, muito animada.'],
  },
  {
    // The library's archive shelf, the first time (UnespLibraryScene).
    id: 'biblioteca_proibidos',
    speaker: BMO,
    prompt: [
      'Guerreiro, estes livros contêm conhecimentos que talvez não devessem ser conhecidos.',
    ],
    options: [
      {
        id: 'interessante',
        label: 'Finalmente algo interessante aqui.',
        reply: ['BMO registrará sua avaliação institucional.'],
      },
      { id: 'prova', label: 'Isso vai cair na prova?', reply: ['BMO espera que não.'] },
      {
        id: 'abrir',
        label: 'Abra todos.',
        reply: ['O guerreiro apresenta níveis preocupantes de curiosidade.'],
      },
      {
        id: 'razao',
        label: 'Talvez estejam escondidos por um motivo.',
        reply: ['Hipótese sensata. BMO gostaria de investigá-la mesmo assim.'],
      },
    ],
    onCancel: 'silence',
    once: true,
  },
  {
    // Théâtre des Vampires, Act I: the third talk with Lestat (after the owner's two).
    id: 'teatro_lestat_funeral',
    speaker: LESTAT,
    prompt: ['Diga-me, Louis. Por que você sempre entra num teatro como quem entra num funeral?'],
    options: [
      {
        id: 'dramatico',
        label: 'Porque toda noite é um funeral.',
        reply: ['Ah. Aí está o Louis que eu conheço.'],
        tag: 'dramatico',
      },
      {
        id: 'ironico',
        label: 'Porque o ingresso foi caro.',
        reply: ['Mortais e suas finanças. Encantador.'],
      },
      {
        id: 'confronto',
        label: 'Porque fui trazido até aqui.',
        reply: ['Convidado, mon cher. Com ingresso. Há uma diferença.'],
      },
      {
        id: 'curioso',
        label: 'Quem escreveu essa peça?',
        reply: ['Uma pergunta excelente. Que eu não vou responder.'],
      },
    ],
    onCancel: 'silence',
    silence: ['O silêncio. Sempre o silêncio. Que elegante.'],
  },
  {
    id: 'teatro_lestat_aplausos',
    speaker: LESTAT,
    prompt: ['E se, ao final, a plateia não aplaudir?'],
    options: [
      {
        id: 'dramatico',
        label: 'Então morrerei uma segunda vez.',
        reply: ['Magnifique.'],
        tag: 'dramatico',
      },
      {
        id: 'ironico',
        label: 'Aí a gente pede reembolso.',
        reply: ['Não existe reembolso na eternidade.'],
      },
      {
        id: 'confronto',
        label: 'Talvez ela esteja do meu lado.',
        reply: ['Que ousadia. Gostei. Não muito.'],
      },
      {
        id: 'curioso',
        label: 'Isso já aconteceu antes?',
        reply: ['Uma vez. Em Paris. Não falamos sobre Paris.'],
      },
    ],
    onCancel: 'silence',
  },
];

/** Lestat's in-scene callback: both answers of that one talk were dramatic. Never saved. */
export const LESTAT_TALK = {
  moments: ['teatro_lestat_funeral', 'teatro_lestat_aplausos'],
  /** The raw talk number (0-based) that plays it: the third, after the owner's two. */
  talkIndex: 2,
  tag: 'dramatico',
  callback: [
    'Mon cher, você possui um talento natural para transformar inconveniências em tragédias.',
  ],
} as const;

/** Where the Goethe book is (unesp/content.ts BOOKS). */
export const GOETHE_BOOK_ID = 'goethe_roma';

// --- callbacks: later references to a few persisted choices -----------------------------------

export const CALLBACKS = {
  decisoes_questionaveis: {
    id: 'decisoes_questionaveis',
    decision: { moment: 'bmo_registro', option: 'decisoes' },
    speaker: BMO,
    lines: [
      'BMO gostaria de lembrar que tomar decisões questionáveis é uma especialidade declarada do guerreiro.',
    ],
  },
  goethe_vinho: {
    id: 'goethe_vinho',
    decision: { moment: 'villa_goethe', option: 'vinho' },
    speaker: BMO,
    lines: [
      'BMO encontrou informações sobre Goethe.',
      'Infelizmente, nenhuma delas esclarece sua tolerância ao álcool.',
    ],
  },
  sirius_flagrante: {
    id: 'sirius_flagrante',
    decision: { moment: 'bmo_sirius', option: 'inocente' },
    speaker: BMO,
    lines: [
      'O suspeito foi visto em flagrante.',
      'BMO reabre a investigação. O guerreiro segue como testemunha de defesa.',
    ],
  },
} as const satisfies Readonly<Record<string, Callback>>;

// --- the registry --------------------------------------------------------------------------------

export const MOMENTS: Readonly<Record<string, Moment>> = Object.fromEntries(
  [...BMO_MOMENTS, ...BABI_MOMENTS, ...SCENE_MOMENTS].map((m) => [m.id, m]),
);

/** The dynamic "Mostrar uma coisa ao BMO" moment for the items Luís has. */
export function showBmoMoment(items: readonly { id: string; name: string }[]): Moment {
  return {
    id: SHOW_BMO.id,
    speaker: BMO,
    prompt: SHOW_BMO.prompt,
    title: 'Mostrar',
    options: items.map((item) => ({
      id: item.id,
      label: item.name,
      reply: SHOW_BMO.reactions[item.id] ?? SHOW_BMO.fallback,
    })),
    onCancel: 'cancel',
  };
}
