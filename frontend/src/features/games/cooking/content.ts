/**
 * Every player-facing line of the cooking minigame (Brazilian Portuguese), kept as data so it
 * can be rewritten without touching gameplay. The chef is fictional. Princess Babi's lines
 * are the owner's (docs/dialogue-to-write.md §1.7): nothing here invents a memory.
 */

export const CHEF_COOKING = {
  /** The introduction (once). */
  intro: [
    'Ah, guerreiro! Você chegou na hora certa.',
    'Meu livro de receitas perdeu algumas páginas. Sem elas, parte dos sabores da minha terra está desaparecendo.',
    'Se encontrar alguma dessas receitas durante suas aventuras, traga-a para mim.',
    'Em troca, posso ensinar você a preparar pratos dignos de um verdadeiro guerreiro.',
  ],
  /** Right after the intro: the first recipe and its ingredients, as a gift. */
  firstRecipe: [
    'Vamos começar pelo mais importante: o ceviche. Esta página eu ainda tenho!',
    'Aqui estão os ingredientes. Quando quiser, é só ir até a bancada de preparo.',
  ],
  giftToast: 'Ingredientes do ceviche',
  /** Choice in the chef's menu. */
  cookWithChef: 'Cozinhar com o chef',
  learnToCook: 'Aprender a cozinhar',
  /** The chef recognises learned and prepared recipes. */
  learnedNotCooked: (name: string) =>
    `Você já sabe preparar ${name}, mas ainda não tentou. Coragem!`,
  prepared: (name: string) => `Seu ${name} já tem fama na cozinha. Quer tentar de novo?`,
  /** Tasting a served dish (by result tier). */
  tasting: {
    first_try: 'Hmm! Toda grande cozinheira e todo grande cozinheiro começaram assim.',
    tasty: 'Ficou gostoso! Dá para sentir o carinho.',
    delicious: 'Delicioso! Parece que você nasceu numa cozinha de Lima.',
    master: 'Digno de um mestre-cuca! Vou guardar o gosto na memória.',
  } as Readonly<Record<string, string>>,
  tutorialStart: 'Primeiro, vamos com calma. Eu explico cada passo.',
  tutorialEnd: 'Você aprendeu um novo sabor! Agora a cozinha é sua.',
} as const;

export const COOKING_TEXT = {
  bookTitle: 'Livro de Receitas Perdidas',
  missingPage: 'Página perdida',
  unknownDish: '???',
  missingHint: 'Uma página deste livro ainda está perdida pelo mundo.',
  notLearned: 'Leve a página ao chef para aprender.',
  prepared: (n: number) => (n === 1 ? 'Preparado 1 vez' : `Preparado ${n} vezes`),
  notPrepared: 'Ainda não preparado',
  best: (label: string) => `Melhor resultado: ${label}`,
  ingredients: 'Ingredientes',
  accompaniments: 'Acompanha',
  techniques: 'Técnicas',
  equipment: 'Precisa de',
  difficulty: 'Dificuldade',
  have: 'tem',
  missing: 'falta',
  bookControls: '< >: página   A: cozinhar   B: voltar',
  bookReadControls: '< >: página   B: voltar',
  missingIngredients: 'Faltam ingredientes:',
  missingIngredientsShort: 'Faltam ingredientes (veja a lista).',
  takeFromSources: 'Pegue o que falta na geladeira, na despensa, no caixote e nos temperos.',
  noSources: 'Esta cozinha não tem esses ingredientes. Traga-os do restaurante peruano.',
  overviewTitle: 'Preparo',
  overviewControls: 'A: começar   B: voltar ao livro',
  stepOf: (i: number, n: number) => `Passo ${i}/${n}`,
  stepDone: 'Passo concluído!',
  pause: 'Pausa',
  /** After a technique's controls: the pause is a long press of the triangle. */
  pauseHint: 'segure ▲: pausa',
  pauseItems: {
    resume: 'Continuar',
    instructions: 'Ver instruções',
    restart: 'Recomeçar o passo',
    quit: 'Sair da cozinha',
  },
  quitConfirm: 'Sair da cozinha? Nada será gasto e o prato não será feito.',
  quitYes: 'Sim, sair',
  quitNo: 'Não, continuar cozinhando',
  saving: 'Guardando o prato...',
  saveFailed: 'Não foi possível salvar. Tente novamente.',
  retry: 'Tentar novamente',
  continueLater: 'Continuar (salva depois)',
  resultTitle: 'Prato preparado!',
  drinkTitle: 'Bebida preparada!',
  firstTime: 'Você aprendeu um novo sabor!',
  learnedRecipe: 'Nova receita aprendida!',
  giftHint: 'O chef deu os ingredientes',
  newBest: 'Seu melhor resultado até agora!',
  stepsSpotOn: (n: number, total: number) => `Passos no ponto: ${n} de ${total}`,
  actions: {
    // Clear about where the dish goes: kept for a dinner with Babi, or eaten by the chef.
    store: 'Guardar (jantar com a Babi)',
    serve: 'Servir ao chef',
    again: 'Cozinhar novamente',
    back: 'Voltar',
  },
  served: 'O chef provou o prato.',
  missingAsset: '(imagem provisória)',
} as const;

/** Sharing a meal with Princess Babi (the owner's lines, docs/dialogue-to-write.md §1.7). */
export const SHARED_MEAL = {
  /** The invitation in Luís's menu when talking to Babi with a prepared meal. */
  invite: 'Quer jantar comigo?',
  chooseDish: 'Qual prato?',
  /** Configurable lines, in order (no real memory is invented). */
  lines: [{ speaker: 'Luís', text: 'Eu que fiz!' }],
  /** Babi's answer (owner's lines, docs/dialogue-to-write.md §1.7): one at random. The
   * carbonara has its own (CARBONARA). */
  babiReplies: [
    'Na próxima eu cozinho para você, ou peço no iFood :p',
    'Ebaaa, depois tem sobremesa :p',
  ],
  eating: 'Os dois dividem a refeição com calma.',
  /** The closing narration (owner's), one page each. */
  end: [
    'Os dois comem...',
    'Luís fica com indigestão porque esqueceu a lactase.',
    'Babi pega uma cervejinha pra finalizar.',
  ],
  /** Its last page, only at home (an apartment has a sofa; the restaurant does not). */
  endAtHome: 'Eles se abraçam no sofá depois.',
  /** Narrative event recorded the first time (no score, no affection meter). */
  firstEventId: 'shared_meal_first',
  /** Optional owner-provided memory ids to offer after a meal (empty: none). */
  memories: [] as readonly string[],
} as const;
