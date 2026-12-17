import type { Clue, ClueTier, WordEntry } from './types';

/**
 * The word bank of O Impostor da UBA: data only, separate from the game logic (engine.ts).
 *
 * To add a word: copy an entry, keep its clues short (they are shown next to the players on a
 * 5" screen, so about 16 characters), give it `tags` (its themes) and `mislead` (themes its
 * misleading clues point to), and three `guesses` (other word ids, the impostor's last-chance
 * options together with the word). The test checks every entry.
 *
 * Tiers: sutil (barely says anything), intermediaria, especifica (almost gives it away),
 * ambigua (fits several words), enganosa (true, but sounds like something else).
 */
export const WORDS: readonly WordEntry[] = [
  // --- psicologia e psicanálise ---
  {
    id: 'psicanalise',
    word: 'Psicanálise',
    category: 'psicologia',
    tags: ['psi', 'teoria', 'fala'],
    mislead: ['dinheiro', 'tempo'],
    clues: {
      sutil: ['Escuta', 'Fala'],
      intermediaria: ['Inconsciente', 'Sessão'],
      especifica: ['Associação livre', 'Freud explica'],
      ambigua: ['Demanda', 'Sintoma'],
      enganosa: ['Caro', 'Anos e anos'],
    },
    guesses: ['freud', 'lacan', 'diva'],
  },
  {
    id: 'freud',
    word: 'Freud',
    category: 'psicologia',
    tags: ['psi', 'teoria', 'pessoa'],
    mislead: ['fumo', 'viagem'],
    clues: {
      sutil: ['Barba', 'Viena'],
      intermediaria: ['Sonhos', 'Pai de tudo'],
      especifica: ['Complexo de Édipo', 'Ato falho'],
      ambigua: ['Clássico', 'Polêmico'],
      enganosa: ['Charuto', 'Mãe'],
    },
    guesses: ['lacan', 'psicanalise', 'goethe'],
  },
  {
    id: 'lacan',
    word: 'Lacan',
    category: 'psicologia',
    tags: ['psi', 'teoria', 'pessoa', 'frances'],
    mislead: ['mapa', 'magia'],
    clues: {
      sutil: ['Francês', 'Difícil'],
      intermediaria: ['Seminário', 'Retorno a Freud'],
      especifica: ['Objeto a', 'Nome-do-Pai'],
      ambigua: ['Estrutura', 'Desejo'],
      enganosa: ['Nó', 'Espelho'],
    },
    guesses: ['freud', 'psicanalise', 'cartografia'],
  },
  {
    id: 'diva',
    word: 'Divã',
    category: 'psicologia',
    tags: ['psi', 'casa', 'objeto'],
    mislead: ['sono', 'conforto'],
    clues: {
      sutil: ['Deitado', 'Couro'],
      intermediaria: ['Consultório', 'Olhar pro teto'],
      especifica: ['Móvel do analista', 'Deita e fala'],
      ambigua: ['Conforto', 'Silêncio'],
      enganosa: ['Soneca', 'Sofá'],
    },
    guesses: ['psicanalise', 'freud', 'biblioteca'],
  },
  // --- cinema e teatro ---
  {
    id: 'cabaret',
    word: 'Cabaret',
    category: 'cinema_teatro',
    tags: ['teatro', 'musica', 'noite', 'alemao'],
    mislead: ['politica', 'bebida'],
    clues: {
      sutil: ['Palco', 'Purpurina'],
      intermediaria: ['Berlim', 'Musical'],
      especifica: ['Willkommen', 'Sally Bowles'],
      ambigua: ['Noite', 'Show'],
      enganosa: ['Nazismo', 'Bar'],
    },
    guesses: ['teatro', 'vitrola', 'goethe'],
  },
  {
    id: 'teatro',
    word: 'Teatro',
    category: 'cinema_teatro',
    tags: ['teatro', 'arte'],
    mislead: ['mentira', 'casa'],
    clues: {
      sutil: ['Cortina', 'Aplauso'],
      intermediaria: ['Ensaio', 'Plateia'],
      especifica: ['Coxia', 'Terceiro sinal'],
      ambigua: ['Drama', 'Personagem'],
      enganosa: ['Fingir', 'Máscara'],
    },
    guesses: ['cabaret', 'impostor', 'vampiro'],
  },
  {
    id: 'lestat',
    word: 'Lestat',
    category: 'vampiros',
    tags: ['vampiro', 'noite', 'pessoa', 'frances'],
    mislead: ['musica', 'moda'],
    clues: {
      sutil: ['Loiro', 'Vaidoso'],
      intermediaria: ['Anne Rice', 'Imortal'],
      especifica: ['Entrevista', 'Louis e ele'],
      ambigua: ['Dramático', 'Elegante'],
      enganosa: ['Rockstar', 'Babados'],
    },
    guesses: ['vampiro', 'goethe', 'princesa'],
  },
  // --- vampiros ---
  {
    id: 'vampiro',
    word: 'Vampiro',
    category: 'vampiros',
    tags: ['vampiro', 'noite', 'sangue'],
    mislead: ['comida', 'casa'],
    clues: {
      sutil: ['Pálido', 'Capa'],
      intermediaria: ['Caixão', 'Presas'],
      especifica: ['Bebe sangue', 'Sem reflexo'],
      ambigua: ['Noite', 'Eterno'],
      enganosa: ['Alho', 'Convite'],
    },
    guesses: ['lestat', 'lich', 'teatro'],
  },
  // --- música ---
  {
    id: 'vitrola',
    word: 'Vitrola',
    category: 'musica',
    tags: ['musica', 'objeto', 'antigo', 'casa'],
    mislead: ['comida', 'tempo'],
    clues: {
      sutil: ['Gira', 'Agulha'],
      intermediaria: ['Lado B', 'Chiado'],
      especifica: ['Toca disco', 'Vinil'],
      ambigua: ['Antigo', 'Som'],
      enganosa: ['Prato', 'Rotação'],
    },
    guesses: ['cabaret', 'biblioteca', 'bmo'],
  },
  // --- literatura ---
  {
    id: 'goethe',
    word: 'Goethe',
    category: 'literatura',
    tags: ['livro', 'pessoa', 'alemao', 'italia', 'antigo'],
    mislead: ['viagem', 'morte'],
    clues: {
      sutil: ['Estátua', 'Alemão'],
      intermediaria: ['Poeta', 'Romantismo'],
      especifica: ['Fausto', 'Werther'],
      ambigua: ['Clássico', 'Monumento'],
      enganosa: ['Pacto', 'Villa'],
    },
    guesses: ['roma', 'freud', 'klimt'],
  },
  {
    id: 'biblioteca',
    word: 'Biblioteca',
    category: 'literatura',
    tags: ['livro', 'uni', 'lugar', 'silencio'],
    mislead: ['mapa', 'segredo'],
    clues: {
      sutil: ['Silêncio', 'Estante'],
      intermediaria: ['Empréstimo', 'Catálogo'],
      especifica: ['Lugar dos livros', 'Bibliotecária'],
      ambigua: ['UNESP', 'Prateleira'],
      enganosa: ['Passagem', 'Arquivo'],
    },
    guesses: ['lich', 'cartografia', 'goethe'],
  },
  // --- gastronomia ---
  {
    id: 'ceviche',
    word: 'Ceviche',
    category: 'gastronomia',
    tags: ['comida', 'peru', 'peixe'],
    mislead: ['bebida', 'gelado'],
    clues: {
      sutil: ['Azedinho', 'Fresco'],
      intermediaria: ['Limão', 'Peixe cru'],
      especifica: ['Leche de tigre', 'Prato peruano'],
      ambigua: ['Restaurante', 'Tempero'],
      enganosa: ['Cebola roxa', 'Muda sua vida'],
    },
    guesses: ['carbonara', 'vinho', 'cigarrinho'],
  },
  {
    id: 'carbonara',
    word: 'Carbonara',
    category: 'gastronomia',
    tags: ['comida', 'italia', 'massa'],
    mislead: ['amor', 'casa'],
    clues: {
      sutil: ['Cremoso', 'Panela'],
      intermediaria: ['Macarrão', 'Gema'],
      especifica: ['Guanciale', 'Bacon e ovo'],
      ambigua: ['Itália', 'Jantar'],
      enganosa: ['Eu que fiz', 'Lactase'],
    },
    guesses: ['ceviche', 'roma', 'vinho'],
  },
  {
    id: 'vinho',
    word: 'Vinho',
    category: 'gastronomia',
    tags: ['bebida', 'italia', 'noite'],
    mislead: ['sangue', 'arte'],
    clues: {
      sutil: ['Taça', 'Safra'],
      intermediaria: ['Uva', 'Brinde'],
      especifica: ['Tinto ou branco', 'Rolha'],
      ambigua: ['Tenda', 'Garrafa'],
      enganosa: ['Vermelho', 'Arbusto'],
    },
    guesses: ['ceviche', 'cigarrinho', 'vampiro'],
  },
  // --- gatos ---
  {
    id: 'tocheco',
    word: 'Tocheco',
    category: 'gatos',
    tags: ['gato', 'casa', 'luis'],
    mislead: ['comida', 'sono'],
    clues: {
      sutil: ['Bigode', 'Ronrona'],
      intermediaria: ['Miau', 'Felino'],
      especifica: ['Irmão do Virgílio', 'Gato do Luís'],
      ambigua: ['Filho', 'Peludo'],
      enganosa: ['Sachê', 'Caixa'],
    },
    guesses: ['virgilio', 'bmo', 'princesa'],
  },
  {
    id: 'virgilio',
    word: 'Virgílio',
    category: 'gatos',
    tags: ['gato', 'casa', 'luis', 'livro'],
    mislead: ['italia', 'magia'],
    clues: {
      sutil: ['Misterioso', 'Patinhas'],
      intermediaria: ['Gato do Luís', 'Sabe coisas'],
      especifica: ['Irmão do Tocheco', 'Guia de Dante'],
      ambigua: ['Filho', 'Sábio'],
      enganosa: ['Poeta romano', 'Inferno'],
    },
    guesses: ['tocheco', 'goethe', 'roma'],
  },
  // --- lugares e memórias ---
  {
    id: 'roma',
    word: 'Roma',
    category: 'lugares',
    tags: ['italia', 'viagem', 'lugar', 'antigo'],
    mislead: ['comida', 'arte'],
    clues: {
      sutil: ['Fila', 'Calor'],
      intermediaria: ['Coliseu', 'Villa Borghese'],
      especifica: ['Capital da Itália', 'Capela Sistina'],
      ambigua: ['Viagem', 'Ruínas'],
      enganosa: ['Date', 'Hotel'],
    },
    guesses: ['goethe', 'carbonara', 'vinho'],
  },
  {
    id: 'cartografia',
    word: 'Cartografia',
    category: 'lugares',
    tags: ['mapa', 'bmo', 'teoria'],
    mislead: ['trem', 'segredo'],
    clues: {
      sutil: ['Linhas', 'Registro'],
      intermediaria: ['Projeto do BMO', 'Mapa'],
      especifica: ['Fenômenos', 'Conexões'],
      ambigua: ['Escala', 'Território'],
      enganosa: ['Trens', 'Minecraft'],
    },
    guesses: ['biblioteca', 'bmo', 'lacan'],
  },
  {
    id: 'cigarrinho',
    word: 'Cigarrinho',
    category: 'cotidiano',
    tags: ['fumo', 'noite', 'festa'],
    mislead: ['china', 'conversa'],
    clues: {
      sutil: ['Isqueiro', 'Lá fora'],
      intermediaria: ['Tabaco', 'Bolar'],
      especifica: ['Fumar um', 'Seda'],
      ambigua: ['Pausa', 'Varanda'],
      enganosa: ['Chinês', 'Fogo'],
    },
    guesses: ['vinho', 'capitalismo', 'teatro'],
  },
  {
    id: 'capitalismo',
    word: 'Capitalismo',
    category: 'cotidiano',
    tags: ['politica', 'dinheiro', 'teoria'],
    mislead: ['comida', 'trabalho'],
    clues: {
      sutil: ['Boleto', 'Segunda-feira'],
      intermediaria: ['Mercado', 'Lucro'],
      especifica: ['Marx critica', 'Mais-valia'],
      ambigua: ['Sistema', 'Crise'],
      enganosa: ['iFood', 'Shopping'],
    },
    guesses: ['impostor', 'psicanalise', 'cigarrinho'],
  },
  {
    id: 'impostor',
    word: 'Impostor',
    category: 'cotidiano',
    tags: ['mentira', 'jogo', 'teatro'],
    mislead: ['psi', 'trabalho'],
    clues: {
      sutil: ['Disfarce', 'Suspeito'],
      intermediaria: ['Blefe', 'Mentira'],
      especifica: ['Este jogo', 'Síndrome de...'],
      ambigua: ['Máscara', 'Segredo'],
      enganosa: ['Pós-graduação', 'Espaço'],
    },
    guesses: ['teatro', 'capitalismo', 'lich'],
  },
  {
    id: 'klimt',
    word: 'Klimt',
    category: 'cinema_teatro',
    tags: ['arte', 'pessoa', 'antigo', 'alemao'],
    mislead: ['dinheiro', 'amor'],
    clues: {
      sutil: ['Dourado', 'Viena'],
      intermediaria: ['Pintor', 'Mosaico'],
      especifica: ['O Beijo', 'Leque'],
      ambigua: ['Arte', 'Moldura'],
      enganosa: ['Ouro', 'Abraço'],
    },
    guesses: ['goethe', 'freud', 'cabaret'],
  },
  // --- Hora de Aventura ---
  {
    id: 'bmo',
    word: 'BMO',
    category: 'hora_de_aventura',
    tags: ['aventura', 'jogo', 'objeto'],
    mislead: ['mapa', 'casa'],
    clues: {
      sutil: ['Botões', 'Verdinho'],
      intermediaria: ['Videogame', 'Robozinho'],
      especifica: ['Be More', 'Amigo do Finn'],
      ambigua: ['Tela', 'Pequeno'],
      enganosa: ['Cartografia', 'Câmera'],
    },
    guesses: ['cartografia', 'guerreiro', 'vitrola'],
  },
  {
    id: 'lich',
    word: 'Lich',
    category: 'hora_de_aventura',
    tags: ['aventura', 'morte', 'magia', 'vilao'],
    mislead: ['livro', 'verde'],
    clues: {
      sutil: ['Verde', 'Ossos'],
      intermediaria: ['Vilão', 'Coroa'],
      especifica: ['Fim de tudo', 'Esqueleto mago'],
      ambigua: ['Antigo', 'Sombra'],
      enganosa: ['Biblioteca', 'Árvore'],
    },
    guesses: ['vampiro', 'bmo', 'biblioteca'],
  },
  {
    id: 'princesa',
    word: 'Princesa',
    category: 'hora_de_aventura',
    tags: ['aventura', 'pessoa', 'realeza'],
    mislead: ['doce', 'casa'],
    clues: {
      sutil: ['Coroa', 'Castelo'],
      intermediaria: ['Jujuba', 'Realeza'],
      especifica: ['Babi', 'Reino Doce'],
      ambigua: ['Vestido', 'Nobre'],
      enganosa: ['Gelada', 'Fofura'],
    },
    guesses: ['guerreiro', 'lestat', 'lich'],
  },
  {
    id: 'guerreiro',
    word: 'Guerreiro',
    category: 'hora_de_aventura',
    tags: ['aventura', 'pessoa', 'luta'],
    mislead: ['luis', 'trabalho'],
    clues: {
      sutil: ['Coragem', 'Espada'],
      intermediaria: ['Herói', 'Batalha'],
      especifica: ['Finn', 'Luís Argeu'],
      ambigua: ['Luta', 'Missão'],
      enganosa: ['Lutando muito', 'Folha'],
    },
    guesses: ['princesa', 'bmo', 'lich'],
  },
  // --- palavras extras do cotidiano ---
  {
    id: 'ressaca',
    word: 'Ressaca',
    category: 'cotidiano',
    tags: ['bebida', 'manha', 'festa'],
    mislead: ['mar', 'comida'],
    clues: {
      sutil: ['Domingo', 'Óculos escuros'],
      intermediaria: ['Dor de cabeça', 'Arrependimento'],
      especifica: ['Dia seguinte', 'Engov'],
      ambigua: ['Cansaço', 'Água'],
      enganosa: ['Mar', 'Onda'],
    },
    guesses: ['vinho', 'cigarrinho', 'capitalismo'],
  },
  // --- postgame only: the word that names the ending ---
  {
    id: 'afeto',
    word: 'Afeto',
    category: 'psicologia',
    tags: ['amor', 'psi', 'rede'],
    mislead: ['mapa', 'teoria'],
    clues: {
      sutil: ['Entre', 'Junto'],
      intermediaria: ['Carinho', 'Vínculo'],
      especifica: ['Rede de...', 'O que BMO procurava'],
      ambigua: ['Sentimento', 'Laço'],
      enganosa: ['Spinoza', 'Conexões'],
    },
    guesses: ['cartografia', 'psicanalise', 'princesa'],
    unlock: 'postgame',
  },
];

/**
 * The impostor's generic clues: vague enough for almost any word. Their tags are broad, so an
 * impostor who uses them blends in a little but never helps anyone.
 */
export const GENERIC_CLUES: readonly Clue[] = [
  { text: 'Clássico', tags: ['antigo', 'arte'], tier: 'generica' },
  { text: 'Depende', tags: [], tier: 'generica' },
  { text: 'Intenso', tags: ['amor', 'noite'], tier: 'generica' },
  { text: 'Polêmico', tags: ['politica', 'teoria'], tier: 'generica' },
  { text: 'Nostalgia', tags: ['antigo', 'casa'], tier: 'generica' },
  { text: 'Noite', tags: ['noite'], tier: 'generica' },
  { text: 'Europa', tags: ['viagem', 'italia', 'alemao', 'frances'], tier: 'generica' },
  { text: 'Lembrança', tags: ['antigo', 'amor'], tier: 'generica' },
  { text: 'Conforto', tags: ['casa'], tier: 'generica' },
  { text: 'Desejo', tags: ['psi', 'amor'], tier: 'generica' },
  { text: 'Tradição', tags: ['antigo', 'comida'], tier: 'generica' },
  { text: 'Mistério', tags: ['segredo', 'magia'], tier: 'generica' },
  { text: 'Intelectual', tags: ['teoria', 'livro'], tier: 'generica' },
  { text: 'Cultura', tags: ['arte', 'teatro'], tier: 'generica' },
  { text: 'Experiência', tags: [], tier: 'generica' },
  { text: 'Personalidade', tags: ['pessoa'], tier: 'generica' },
  { text: 'Bauru', tags: ['lugar', 'uni'], tier: 'generica' },
  { text: 'Sei lá, ai', tags: [], tier: 'generica' },
];

/** The words that may be drawn now (the postgame ones only after the ending). */
export function availableWords(postgame: boolean): WordEntry[] {
  return WORDS.filter((w) => w.unlock !== 'postgame' || postgame);
}

export function wordById(id: string): WordEntry | undefined {
  return WORDS.find((w) => w.id === id);
}

/** A clue of the word, with the themes its tier evokes. */
export function wordClue(entry: WordEntry, tier: ClueTier, text: string): Clue {
  const tags =
    tier === 'ambigua'
      ? entry.tags.slice(0, 1)
      : tier === 'enganosa'
        ? [...entry.mislead, ...entry.tags.slice(0, 1)]
        : entry.tags;
  return { text, tags, tier };
}

/** Every clue of the word, with its tags. */
export function cluesOf(entry: WordEntry): Clue[] {
  return (Object.keys(entry.clues) as ClueTier[]).flatMap((tier) =>
    entry.clues[tier].map((text) => wordClue(entry, tier, text)),
  );
}

/**
 * Every clue of every word, indexed by tag: what an impostor can associate with the themes
 * already said at the table. Built once (the bank is static).
 */
let byTag: Map<string, Clue[]> | null = null;
export function cluesByTag(): Map<string, Clue[]> {
  if (byTag) return byTag;
  byTag = new Map();
  for (const w of WORDS) {
    for (const clue of cluesOf(w)) {
      // Very specific clues name their word: an impostor would not dare say them blind.
      if (clue.tier === 'especifica') continue;
      for (const t of clue.tags) {
        const list = byTag.get(t) ?? [];
        if (!list.some((c) => c.text === clue.text)) list.push(clue);
        byTag.set(t, list);
      }
    }
  }
  return byTag;
}
