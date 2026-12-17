import { equipmentFor } from '../cooking/techniques';
import type {
  Equipment,
  IngredientRequirement,
  RecipeDifficulty,
  RecipeStep,
} from '../cooking/types';
import type { RecipeProgressSave, SaveData } from '../state/save';

export type { RecipeDifficulty } from '../cooking/types';

/**
 * "Receitas Perdidas": the data-driven catalog of the cooking minigame (ingredients, the
 * restaurant's stations, recipes and their lost pages). Pure TypeScript (no Phaser).
 *
 * A recipe is configuration only: its ordered steps reference reusable techniques
 * (cooking/techniques.ts) with their own settings. Scenes never contain recipe logic. Nothing
 * here costs money: there is no economy. These are simplified gameplay representations, not
 * real-world cooking instructions.
 */

// --- ingredients --------------------------------------------------------------------------

export type IngredientCategory =
  'seafood' | 'vegetables' | 'fruits' | 'herbs' | 'spices' | 'grains' | 'prepared';

export const INGREDIENT_CATEGORIES: Readonly<Record<IngredientCategory, string>> = {
  seafood: 'Frutos do mar',
  vegetables: 'Legumes e verduras',
  fruits: 'Frutas',
  herbs: 'Ervas',
  spices: 'Temperos e pimentas',
  grains: 'Grãos',
  prepared: 'Carnes, laticínios e preparados',
};

export interface IngredientDefinition {
  id: string;
  name: string;
  category: IngredientCategory;
  description: string;
  /** Icon name in sprites/cooking/ingredients.json (by default the id itself). */
  icon: string;
  /** Ingredients stack in the inventory (max 999). */
  stackable: true;
}

const ing = (
  id: string,
  name: string,
  category: IngredientCategory,
  description: string,
): IngredientDefinition => ({ id, name, category, description, icon: id, stackable: true });

export const INGREDIENTS: readonly IngredientDefinition[] = [
  ing('fish', 'Peixe branco', 'seafood', 'Peixe fresco de carne firme, o coração do ceviche.'),
  ing('lime', 'Limão', 'fruits', 'Limão ácido e suculento. No Peru, o limão "cura" o peixe.'),
  ing('red_onion', 'Cebola roxa', 'vegetables', 'Cortada em fatias bem finas (à pluma).'),
  ing('aji_limo', 'Pimenta (ají limo)', 'spices', 'Pimenta pequena, perfumada e picante.'),
  ing('cilantro', 'Coentro', 'herbs', 'Folhas frescas que perfumam o prato.'),
  ing('salt', 'Sal', 'spices', 'Uma pitada na hora certa.'),
  ing('sweet_potato', 'Batata-doce', 'vegetables', 'Cozida, acompanha o ceviche.'),
  ing('choclo', 'Milho (choclo)', 'vegetables', 'Milho andino de grãos grandes.'),
  ing('beef', 'Carne bovina', 'prepared', 'Cortada em tiras para saltear.'),
  ing('tomato', 'Tomate', 'vegetables', 'Em gomos, salteado rapidamente.'),
  ing(
    'aji_amarillo',
    'Pimenta amarela',
    'spices',
    'A pimenta amarela, base de muitos molhos peruanos.',
  ),
  ing('soy_sauce', 'Molho de soja', 'prepared', 'Herança da cozinha chifa (sino-peruana).'),
  ing('vinegar', 'Vinagre', 'prepared', 'Um toque ácido.'),
  ing('potato', 'Batata', 'vegetables', 'O Peru tem milhares de variedades de batata.'),
  ing('yellow_potato', 'Batata amarela', 'vegetables', 'Cremosa, ideal para a causa.'),
  ing('rice', 'Arroz', 'grains', 'Arroz branco soltinho.'),
  ing('chicken', 'Frango', 'prepared', 'Cozido e desfiado.'),
  ing('bread', 'Pão', 'grains', 'Engrossa o creme do ají de gallina.'),
  ing('evaporated_milk', 'Leite', 'prepared', 'Deixa os molhos cremosos.'),
  ing('walnuts', 'Nozes', 'prepared', 'Moídas no creme.'),
  ing('queso_fresco', 'Queijo', 'prepared', 'Queijo branco suave.'),
  ing('eggs', 'Ovos', 'prepared', 'Cozidos, em fatias ou na massa.'),
  ing('olives', 'Azeitonas pretas', 'prepared', 'Para decorar.'),
  ing('avocado', 'Abacate', 'fruits', 'Em camadas na causa.'),
  ing('crackers', 'Bolachas', 'grains', 'Engrossam o molho huancaína.'),
  ing('lettuce', 'Alface', 'vegetables', 'A cama verde do prato.'),
  ing('spring_onion', 'Cebolinha', 'herbs', 'Fresca, por cima do chaufa.'),
  ing('ginger', 'Gengibre', 'spices', 'Perfume típico do chifa.'),
  ing('beef_heart', 'Coração bovino', 'prepared', 'O corte tradicional dos anticuchos.'),
  ing('aji_panca', 'Ají panca', 'spices', 'Pimenta vermelha defumada, pouco picante.'),
  ing('garlic', 'Alho', 'vegetables', 'Base de muitos temperos.'),
  ing('cumin', 'Cominho', 'spices', 'Tempero quente e terroso.'),
  ing('purple_corn', 'Milho roxo', 'grains', 'Dá a cor da chicha morada.'),
  ing('pineapple', 'Abacaxi', 'fruits', 'As cascas também vão para a panela.'),
  ing('cinnamon', 'Canela', 'spices', 'Em pau.'),
  ing('cloves', 'Cravo', 'spices', 'Poucos, para perfumar.'),
  ing('sugar', 'Açúcar', 'prepared', 'Só o necessário.'),
  ing('pisco', 'Pisco', 'prepared', 'Destilado de uva peruano.'),
  ing('egg_white', 'Clara de ovo', 'prepared', 'Faz a espuma do pisco sour.'),
  ing('bitters', 'Amargo de angostura', 'prepared', 'Três gotas sobre a espuma.'),
  ing('oil', 'Óleo', 'prepared', 'Para saltear em fogo alto.'),
  ing('mayonnaise', 'Maionese', 'prepared', 'Liga o recheio da causa.'),
  ing('onion', 'Cebola', 'vegetables', 'Cebola comum, picadinha para os molhos.'),
  // Roman pantry (the carbonara from Villa Borghese).
  ing('spaghetti', 'Espaguete', 'grains', 'Massa longa e fina, para cozinhar al dente.'),
  ing('guanciale', 'Guanciale', 'prepared', 'Bochecha de porco curada, a alma da carbonara.'),
  ing('pecorino', 'Pecorino romano', 'prepared', 'Queijo de ovelha, salgado e marcante.'),
  ing('black_pepper', 'Pimenta-do-reino', 'spices', 'Moída na hora, bem generosa.'),
];

export function ingredientById(id: string): IngredientDefinition | undefined {
  return INGREDIENTS.find((i) => i.id === id);
}

/**
 * Names of prepared items (cut, cooked, mixed...) used inside recipes and on plates. They are
 * never stored in the inventory: only raw ingredients and finished meals are.
 */
export const PREPARED_NAMES: Readonly<Record<string, string>> = {
  fish_cubes: 'Peixe em cubos',
  red_onion_sliced: 'Cebola roxa em fatias',
  lime_juice: 'Suco de limão',
  lime_half: 'Meio limão',
  cilantro_chopped: 'Coentro picado',
  aji_limo_chopped: 'Pimenta picada',
  beef_strips: 'Tiras de carne',
  beef_cooked: 'Carne salteada',
  tomato_wedges: 'Tomate em pedaços',
  potato_fries: 'Batatas fritas',
  rice_cooked: 'Arroz branco',
  chicken_shredded: 'Frango desfiado',
  avocado_sliced: 'Abacate fatiado',
  potato_mash: 'Purê de batata amarela',
  yellow_sauce: 'Creme de pimenta amarela',
  beef_heart_cubes: 'Cubos de coração',
  skewer_raw: 'Espetinho',
  skewer_cooked: 'Espetinho grelhado',
  chaufa: 'Arroz salteado',
  egg_scrambled: 'Ovo mexido',
  spring_onion_chopped: 'Cebolinha picada',
  chicha: 'Chicha morada',
  bread_soaked: 'Pão no leite',
  onion_chopped: 'Cebola picada',
  ginger_chopped: 'Gengibre picado',
  garlic_chopped: 'Alho picado',
  pineapple_pieces: 'Abacaxi em pedaços',
  sweet_potato_slices: 'Batata-doce',
  choclo_kernels: 'Milho',
  spaghetti_cooked: 'Espaguete al dente',
  guanciale_crispy: 'Guanciale crocante',
  carbonara_cream: 'Creme de ovo e pecorino',
  carbonara: 'Espaguete à carbonara',
  pecorino_grated: 'Pecorino ralado',
};

/** Display name of an ingredient, a prepared item or a meal. */
export function itemName(id: string): string {
  return (
    ingredientById(id)?.name ??
    PREPARED_NAMES[id] ??
    (id.startsWith(MEAL_PREFIX) ? (recipeById(id.slice(MEAL_PREFIX.length))?.name ?? id) : id)
  );
}

// --- the restaurant's stations (Tiled `cooking_station` objects) ----------------------------------

export type CookingStationId =
  | 'refrigerator'
  | 'pantry'
  | 'vegetable_basket'
  | 'spice_shelf'
  | 'sink'
  | 'prep_counter'
  | 'mixing_station'
  | 'stove'
  | 'plating_station'
  | 'service_counter';

/**
 * A place in the restaurant's kitchen. `cook`: starts the cooking minigame there; `source`:
 * a place to take ingredients from (see cooking/kitchens.ts). Others only describe themselves.
 */
export interface CookingStation {
  id: CookingStationId;
  name: string;
  description: string;
  role: 'cook' | 'source' | 'serve' | 'scenery';
}

export const COOKING_STATIONS: Readonly<Record<CookingStationId, CookingStation>> = {
  refrigerator: {
    id: 'refrigerator',
    name: 'Geladeira',
    description: 'Peixe fresco, limões e tudo o que precisa ficar gelado.',
    role: 'source',
  },
  pantry: {
    id: 'pantry',
    name: 'Despensa',
    description: 'Batatas de todas as cores, milho, arroz, molhos.',
    role: 'source',
  },
  vegetable_basket: {
    id: 'vegetable_basket',
    name: 'Caixote de legumes',
    description: 'Cebolas, tomates, alho e ervas frescas.',
    role: 'source',
  },
  spice_shelf: {
    id: 'spice_shelf',
    name: 'Prateleira de temperos',
    description: 'Sal, pimentas e potes com cheiro de viagem.',
    role: 'source',
  },
  sink: {
    id: 'sink',
    name: 'Pia',
    description: 'Tudo começa com ingredientes bem lavados.',
    role: 'scenery',
  },
  prep_counter: {
    id: 'prep_counter',
    name: 'Bancada de preparo',
    description: 'A tábua, a faca e muita paciência.',
    role: 'cook',
  },
  mixing_station: {
    id: 'mixing_station',
    name: 'Mesa de mistura',
    description: 'Tigelas para misturar, temperar e espremer limões.',
    role: 'cook',
  },
  stove: {
    id: 'stove',
    name: 'Fogão',
    description: 'Panelas e frigideiras. Fogo alto para saltear!',
    role: 'cook',
  },
  plating_station: {
    id: 'plating_station',
    name: 'Montagem',
    description: 'Onde o prato ganha forma e cor.',
    role: 'cook',
  },
  service_counter: {
    id: 'service_counter',
    name: 'Balcão de serviço',
    description: 'Daqui o prato segue para a mesa.',
    role: 'serve',
  },
};

export const COOKING_STATION_IDS = Object.keys(COOKING_STATIONS) as CookingStationId[];

export function isCookingStationId(value: unknown): value is CookingStationId {
  return typeof value === 'string' && value in COOKING_STATIONS;
}

// --- recipes ----------------------------------------------------------------------------

export const MEAL_PREFIX = 'meal_';

export interface RecipeDefinition {
  /** Stable id (saves refer to it). */
  id: string;
  name: string;
  kind: 'prato' | 'bebida';
  /** Illustration: frame in sprites/peru/dishes.png (see peru_fx.DISHES). */
  frame: number;
  description: string;
  /** Consumed when the dish is committed (never before). */
  ingredients: readonly IngredientRequirement[];
  /** Optional accompaniments: shown in the book, never required, never consumed. */
  accompaniments?: readonly string[];
  difficulty: RecipeDifficulty;
  /** Written instructions (shown in the recipe book once learned). */
  instructions: readonly string[];
  /** Ordered playable steps. Empty: not playable yet (shown, never startable). */
  steps: readonly RecipeStep[];
  /** The lost notebook page that holds this recipe. */
  pageId: string;
  /**
   * How it is unlocked: the chef teaches it, its lost page is returned to him, or (`found`)
   * the recipe is complete where Luís finds it and he learns it at once.
   */
  unlock: 'chef' | 'page' | 'found';
  /** Only these kitchens can cook it (default: any kitchen with the equipment). */
  kitchens?: readonly string[];
  /**
   * Not part of the chef's notebook: never on the restaurant menu, and absent from the book
   * until Luís discovers it (an undiscovered secret is never hinted at).
   */
  secret?: boolean;
  /** The meal added to the inventory (a stack). */
  output: string;
  /** Narrative hooks: the meal can be shared with Princess Babi. */
  narrative?: { sharedMeal: boolean };
  /** Optional cultural note (accurate, short). */
  note?: string;
}

const req = (...pairs: (string | [string, number])[]): IngredientRequirement[] =>
  pairs.map((p) => (typeof p === 'string' ? { id: p, amount: 1 } : { id: p[0], amount: p[1] }));

const ROUND: readonly ('up' | 'right' | 'down' | 'left')[] = ['up', 'right', 'down', 'left'];

export const RECIPES: readonly RecipeDefinition[] = [
  {
    id: 'ceviche',
    name: 'Ceviche Peruano',
    kind: 'prato',
    frame: 0,
    description: 'Peixe fresco "cozido" no limão, com cebola roxa, pimenta e coentro.',
    ingredients: req('fish', ['lime', 2], 'red_onion', 'aji_limo', 'cilantro', 'salt'),
    accompaniments: ['sweet_potato', 'choclo'],
    difficulty: 1,
    instructions: [
      'Separe peixe, limões, cebola roxa, pimenta, coentro e sal.',
      'Corte o peixe em cubos.',
      'Fatie a cebola roxa bem fininha.',
      'Pique o coentro e a pimenta.',
      'Esprema os limões.',
      'Junte tudo e misture com cuidado.',
      'Tempere com sal.',
      'Monte o prato com batata-doce e milho.',
    ],
    // The tutorial: no stove (the lime "cooks" the fish).
    steps: [
      {
        id: 'gather',
        label: 'Separe os ingredientes',
        chef: 'Primeiro, separe o que vai no ceviche. O resto fica na bancada.',
        config: {
          technique: 'select_ingredients',
          pick: [
            { id: 'fish' },
            { id: 'lime', count: 2 },
            { id: 'red_onion' },
            { id: 'aji_limo' },
            { id: 'cilantro' },
            { id: 'salt' },
          ],
          decoys: ['tomato', 'potato', 'chicken'],
        },
      },
      {
        id: 'cut_fish',
        label: 'Corte o peixe em cubos',
        chef: 'Primeiro, vamos cortar o peixe.',
        weight: 1.5,
        config: { technique: 'cut', ingredient: 'fish', pattern: 'cubes', cuts: 4 },
      },
      {
        id: 'slice_onion',
        label: 'Fatie a cebola roxa',
        chef: 'Agora a cebola roxa, em fatias bem finas.',
        config: { technique: 'cut', ingredient: 'red_onion', pattern: 'slices', cuts: 4 },
      },
      {
        id: 'chop_cilantro',
        label: 'Pique o coentro',
        config: { technique: 'cut', ingredient: 'cilantro', pattern: 'fine', cuts: 3 },
      },
      {
        id: 'chop_pepper',
        label: 'Pique a pimenta',
        config: { technique: 'cut', ingredient: 'aji_limo', pattern: 'fine', cuts: 3 },
      },
      {
        id: 'squeeze',
        label: 'Esprema os limões',
        chef: 'Agora precisamos espremer os limões.',
        config: { technique: 'squeeze', ingredient: 'lime', fruits: 2, target: [0.62, 0.84] },
      },
      {
        id: 'combine',
        label: 'Misture tudo',
        chef: 'Muito bem! Misture tudo com cuidado.',
        config: {
          technique: 'mix',
          ingredients: ['fish_cubes', 'red_onion_sliced', 'cilantro_chopped', 'aji_limo_chopped'],
          sequence: ROUND,
          turns: 2,
          vessel: 'bowl',
          result: 'fish_cubes',
        },
      },
      {
        id: 'season',
        label: 'Tempere com sal',
        chef: 'Uma pitada de sal. Nem muito, nem pouco.',
        config: {
          technique: 'season',
          ingredient: 'salt',
          target: [0.4, 0.62],
          container: 'shaker_salt',
        },
      },
      {
        id: 'plate',
        label: 'Monte o prato',
        chef: 'Agora é só montar o prato. Do seu jeito!',
        config: {
          technique: 'plate',
          main: ['fish_cubes', 'red_onion_sliced'],
          extras: ['sweet_potato_slices', 'choclo_kernels', 'lime_half', 'cilantro_chopped'],
        },
      },
    ],
    pageId: 'pagina_ceviche',
    unlock: 'chef',
    output: 'meal_ceviche',
    narrative: { sharedMeal: true },
    note: 'Prato emblemático do Peru, reconhecido como Patrimônio Cultural da Nação. O suco ácido do limão firma o peixe cru.',
  },
  {
    id: 'lomo_saltado',
    name: 'Lomo Saltado',
    kind: 'prato',
    frame: 1,
    description:
      'Tiras de carne salteadas com cebola, tomate e molho de soja, com batatas fritas e arroz.',
    ingredients: req('beef', 'red_onion', 'tomato', 'potato', 'soy_sauce', 'rice', 'oil'),
    difficulty: 3,
    instructions: [
      'Fatie a carne em tiras.',
      'Corte a cebola e o tomate.',
      'Corte as batatas em palitos.',
      'Aqueça bem a frigideira.',
      'Salteie a carne em fogo alto.',
      'Junte os legumes e o molho de soja.',
      'Controle o fogo até tudo ficar no ponto.',
      'Sirva com arroz e batatas.',
    ],
    steps: [
      {
        id: 'gather',
        label: 'Separe os ingredientes',
        config: {
          technique: 'select_ingredients',
          pick: [
            { id: 'beef' },
            { id: 'red_onion' },
            { id: 'tomato' },
            { id: 'potato' },
            { id: 'soy_sauce' },
            { id: 'rice' },
            { id: 'oil' },
          ],
          decoys: ['fish', 'lime', 'cilantro'],
        },
      },
      {
        id: 'slice_beef',
        label: 'Fatie a carne em tiras',
        config: { technique: 'cut', ingredient: 'beef', pattern: 'slices', cuts: 5 },
      },
      {
        id: 'cut_onion',
        label: 'Corte a cebola roxa',
        config: { technique: 'cut', ingredient: 'red_onion', pattern: 'slices', cuts: 3 },
      },
      {
        id: 'cut_tomato',
        label: 'Corte o tomate',
        config: { technique: 'cut', ingredient: 'tomato', pattern: 'pieces', cuts: 3 },
      },
      {
        id: 'cut_potato',
        label: 'Corte as batatas em palitos',
        config: { technique: 'cut', ingredient: 'potato', pattern: 'slices', cuts: 4 },
      },
      {
        id: 'heat_pan',
        label: 'Aqueça a frigideira',
        chef: 'Lomo saltado pede fogo alto. Aqueça bem a frigideira.',
        config: {
          technique: 'heat_control',
          ingredients: [],
          target: 'high',
          seconds: 3,
          vessel: 'pan',
        },
      },
      {
        id: 'saute_beef',
        label: 'Salteie a carne',
        chef: 'Agora a carne. Mantenha o fogo na faixa, sem queimar!',
        weight: 1.5,
        config: {
          technique: 'heat_control',
          ingredients: ['beef_strips'],
          cooked: 'beef_cooked',
          target: 'high',
          seconds: 7,
          vessel: 'pan',
        },
      },
      {
        id: 'add_vegetables',
        label: 'Junte os legumes e o tempero',
        chef: 'Os legumes entram antes do molho de soja.',
        config: {
          technique: 'add_ingredients',
          ingredients: ['red_onion_sliced', 'tomato_wedges', 'soy_sauce'],
          orders: [
            ['red_onion_sliced', 'tomato_wedges', 'soy_sauce'],
            ['tomato_wedges', 'red_onion_sliced', 'soy_sauce'],
          ],
          vessel: 'pan',
          hint: 'Primeiro os legumes, o molho por último.',
        },
      },
      {
        id: 'manage_heat',
        label: 'Controle o fogo',
        chef: 'Agora fogo médio, só até os legumes amaciarem.',
        weight: 1.5,
        config: {
          technique: 'heat_control',
          ingredients: ['beef_cooked', 'red_onion_sliced', 'tomato_wedges'],
          target: 'medium',
          seconds: 7,
          vessel: 'pan',
        },
      },
      {
        id: 'plate',
        label: 'Sirva com arroz e batatas',
        config: {
          technique: 'plate',
          main: ['beef_cooked', 'rice_cooked', 'potato_fries'],
          extras: ['tomato_wedges'],
        },
      },
    ],
    pageId: 'pagina_lomo_saltado',
    unlock: 'page',
    output: 'meal_lomo_saltado',
    narrative: { sharedMeal: true },
    note: 'Um clássico da cozinha chifa: técnica de wok chinesa com ingredientes peruanos.',
  },
  {
    id: 'aji_de_gallina',
    name: 'Ají de Gallina',
    kind: 'prato',
    frame: 2,
    description: 'Frango desfiado num creme de pimenta amarela, pão e leite.',
    ingredients: req(
      'chicken',
      'aji_amarillo',
      'bread',
      'evaporated_milk',
      'onion',
      'queso_fresco',
      'rice',
    ),
    difficulty: 4,
    instructions: [
      'Pique a cebola.',
      'Desfie o frango.',
      'Prepare o creme: cebola, pimenta amarela, pão e leite.',
      'Cozinhe em fogo baixo.',
      'Junte o frango e o queijo e mexa até o ponto.',
      'Sirva com arroz.',
    ],
    steps: [
      {
        id: 'gather',
        label: 'Separe os ingredientes',
        config: {
          technique: 'select_ingredients',
          pick: [
            'chicken',
            'aji_amarillo',
            'bread',
            'evaporated_milk',
            'onion',
            'queso_fresco',
            'rice',
          ].map((id) => ({ id })),
          decoys: ['beef', 'lime'],
        },
      },
      {
        id: 'chop_onion',
        label: 'Pique a cebola',
        config: { technique: 'cut', ingredient: 'onion', pattern: 'fine', cuts: 3 },
      },
      {
        id: 'shred_chicken',
        label: 'Desfie o frango',
        config: { technique: 'cut', ingredient: 'chicken', pattern: 'fine', cuts: 4 },
      },
      {
        id: 'sauce',
        label: 'Prepare o creme',
        config: {
          technique: 'add_ingredients',
          ingredients: ['onion_chopped', 'aji_amarillo', 'bread_soaked', 'evaporated_milk'],
          orders: [['onion_chopped', 'aji_amarillo', 'bread_soaked', 'evaporated_milk']],
          vessel: 'pot',
          hint: 'Cebola, pimenta, pão e, por fim, o leite.',
        },
      },
      {
        id: 'simmer',
        label: 'Cozinhe em fogo baixo',
        config: {
          technique: 'heat_control',
          ingredients: ['yellow_sauce'],
          target: 'low',
          seconds: 7,
          vessel: 'pot',
        },
      },
      {
        id: 'stir',
        label: 'Mexa até dar o ponto',
        weight: 1.5,
        config: {
          technique: 'mix',
          ingredients: ['yellow_sauce', 'chicken_shredded', 'queso_fresco'],
          sequence: ROUND,
          turns: 3,
          vessel: 'pot',
          result: 'yellow_sauce',
        },
      },
      {
        id: 'plate',
        label: 'Monte o prato',
        config: { technique: 'plate', main: ['yellow_sauce', 'rice_cooked'], extras: [] },
      },
    ],
    pageId: 'pagina_aji_de_gallina',
    unlock: 'page',
    output: 'meal_aji_de_gallina',
    narrative: { sharedMeal: true },
  },
  {
    id: 'causa_limena',
    name: 'Causa Limeña',
    kind: 'prato',
    frame: 3,
    description:
      'Camadas de purê de batata com limão e pimenta amarela, recheadas, servidas frias.',
    ingredients: req('yellow_potato', 'lime', 'aji_amarillo', 'avocado', 'chicken', 'mayonnaise'),
    difficulty: 3,
    instructions: [
      'Corte e cozinhe as batatas.',
      'Amasse até virar purê.',
      'Tempere com pimenta amarela e limão.',
      'Prepare o recheio de frango com maionese.',
      'Monte as camadas.',
      'Decore o prato.',
    ],
    steps: [
      {
        id: 'gather',
        label: 'Separe os ingredientes',
        config: {
          technique: 'select_ingredients',
          pick: ['yellow_potato', 'lime', 'aji_amarillo', 'avocado', 'chicken', 'mayonnaise'].map(
            (id) => ({ id }),
          ),
          decoys: ['tomato', 'rice'],
        },
      },
      {
        id: 'cut_potatoes',
        label: 'Prepare as batatas',
        config: { technique: 'cut', ingredient: 'yellow_potato', pattern: 'pieces', cuts: 3 },
      },
      {
        id: 'mash',
        label: 'Amasse as batatas',
        chef: 'Amasse sem pressa: a causa pede um purê bem lisinho.',
        config: {
          technique: 'mash',
          ingredient: 'yellow_potato',
          presses: 10,
          result: 'potato_mash',
        },
      },
      {
        id: 'season',
        label: 'Tempere com pimenta amarela',
        config: {
          technique: 'season',
          ingredient: 'aji_amarillo',
          target: [0.35, 0.6],
          container: 'shaker_yellow',
        },
      },
      {
        id: 'squeeze',
        label: 'Esprema o limão',
        config: { technique: 'squeeze', ingredient: 'lime', fruits: 1, target: [0.55, 0.8] },
      },
      {
        id: 'filling',
        label: 'Prepare o recheio',
        config: {
          technique: 'mix',
          ingredients: ['chicken_shredded', 'mayonnaise'],
          sequence: ROUND,
          turns: 1,
          vessel: 'bowl',
          result: 'chicken_shredded',
        },
      },
      {
        id: 'layers',
        label: 'Monte as camadas',
        chef: 'Purê, recheio, abacate... uma camada de cada vez.',
        config: {
          technique: 'assemble',
          layers: ['potato_mash', 'chicken_shredded', 'avocado_sliced'],
        },
      },
      {
        id: 'decorate',
        label: 'Decore o prato',
        config: { technique: 'plate', main: [], extras: ['avocado_sliced', 'lime_half'] },
      },
    ],
    pageId: 'pagina_causa_limena',
    unlock: 'page',
    output: 'meal_causa_limena',
    narrative: { sharedMeal: true },
  },
  {
    id: 'papa_a_la_huancaina',
    name: 'Papa a la Huancaína',
    kind: 'prato',
    frame: 4,
    description: 'Batatas cozidas cobertas por um molho cremoso de queijo e pimenta amarela.',
    ingredients: req(
      'potato',
      'queso_fresco',
      'aji_amarillo',
      'evaporated_milk',
      'crackers',
      'lettuce',
      'eggs',
      'olives',
    ),
    difficulty: 1,
    instructions: [],
    steps: [],
    pageId: 'pagina_papa_a_la_huancaina',
    unlock: 'page',
    output: 'meal_papa_a_la_huancaina',
    note: 'O nome lembra Huancayo, cidade dos Andes centrais.',
  },
  {
    id: 'arroz_chaufa',
    name: 'Arroz Chaufa',
    kind: 'prato',
    frame: 5,
    description: 'Arroz salteado com ovos, frango, cebolinha, gengibre e molho de soja.',
    ingredients: req('rice', 'eggs', 'chicken', 'spring_onion', 'ginger', 'soy_sauce'),
    difficulty: 5,
    instructions: [
      'Pique a cebolinha e o gengibre.',
      'Aqueça bem a frigideira.',
      'Adicione cada ingrediente na sua vez.',
      'Salteie em fogo alto, mexendo sempre.',
      'Monte o prato.',
    ],
    steps: [
      {
        id: 'gather',
        label: 'Separe os ingredientes',
        config: {
          technique: 'select_ingredients',
          pick: ['rice', 'eggs', 'chicken', 'spring_onion', 'ginger', 'soy_sauce'].map((id) => ({
            id,
          })),
          decoys: ['potato', 'lime', 'tomato'],
        },
      },
      {
        id: 'chop_spring_onion',
        label: 'Pique a cebolinha',
        config: { technique: 'cut', ingredient: 'spring_onion', pattern: 'fine', cuts: 3 },
      },
      {
        id: 'chop_ginger',
        label: 'Pique o gengibre',
        config: { technique: 'cut', ingredient: 'ginger', pattern: 'fine', cuts: 3, tolerance: 5 },
      },
      {
        id: 'heat_pan',
        label: 'Aqueça a frigideira',
        config: {
          technique: 'heat_control',
          ingredients: [],
          target: 'high',
          seconds: 3,
          vessel: 'pan',
        },
      },
      {
        id: 'sequence',
        label: 'Cada coisa na sua vez',
        config: {
          technique: 'add_ingredients',
          ingredients: [
            'egg_scrambled',
            'ginger_chopped',
            'chicken_shredded',
            'rice_cooked',
            'soy_sauce',
            'spring_onion_chopped',
          ],
          orders: [
            [
              'egg_scrambled',
              'ginger_chopped',
              'chicken_shredded',
              'rice_cooked',
              'soy_sauce',
              'spring_onion_chopped',
            ],
            [
              'ginger_chopped',
              'egg_scrambled',
              'chicken_shredded',
              'rice_cooked',
              'soy_sauce',
              'spring_onion_chopped',
            ],
          ],
          vessel: 'pan',
          hint: 'Ovo e gengibre, frango, arroz, molho e cebolinha no fim.',
        },
      },
      {
        id: 'wok',
        label: 'Salteie em fogo alto',
        weight: 1.5,
        config: {
          technique: 'heat_control',
          ingredients: ['chaufa'],
          target: 'high',
          seconds: 8,
          vessel: 'pan',
        },
      },
      {
        id: 'toss',
        label: 'Mexa sem parar',
        config: {
          technique: 'mix',
          ingredients: ['chaufa'],
          sequence: ['left', 'right', 'left', 'right'],
          turns: 2,
          vessel: 'pot',
          result: 'chaufa',
        },
      },
      {
        id: 'plate',
        label: 'Monte o prato',
        config: { technique: 'plate', main: ['chaufa'], extras: ['spring_onion_chopped'] },
      },
    ],
    pageId: 'pagina_arroz_chaufa',
    unlock: 'page',
    output: 'meal_arroz_chaufa',
    narrative: { sharedMeal: true },
    note: 'Nasceu da imigração chinesa no Peru (a cozinha chifa).',
  },
  {
    id: 'anticuchos',
    name: 'Anticuchos',
    kind: 'prato',
    frame: 6,
    description: 'Espetinhos de coração bovino marinados em pimenta panca, grelhados.',
    ingredients: req('beef_heart', 'aji_panca', 'garlic', 'cumin', 'vinegar', 'potato', 'choclo'),
    difficulty: 4,
    instructions: [
      'Corte o coração em cubos.',
      'Prepare a marinada.',
      'Monte os espetinhos.',
      'Grelhe, virando na hora certa.',
      'Sirva com batata e milho.',
    ],
    steps: [
      {
        id: 'gather',
        label: 'Separe os ingredientes',
        config: {
          technique: 'select_ingredients',
          pick: ['beef_heart', 'aji_panca', 'garlic', 'cumin', 'vinegar', 'potato', 'choclo'].map(
            (id) => ({ id }),
          ),
          decoys: ['fish', 'rice'],
        },
      },
      {
        id: 'cut',
        label: 'Corte em cubos',
        config: { technique: 'cut', ingredient: 'beef_heart', pattern: 'cubes', cuts: 3 },
      },
      {
        id: 'marinade',
        label: 'Prepare a marinada',
        config: {
          technique: 'add_ingredients',
          ingredients: ['aji_panca', 'garlic_chopped', 'cumin', 'vinegar', 'beef_heart_cubes'],
          orders: [],
          vessel: 'bowl',
          hint: 'Tudo na tigela, na ordem que quiser.',
        },
      },
      {
        id: 'season',
        label: 'Tempere a marinada',
        config: {
          technique: 'season',
          ingredient: 'aji_panca',
          target: [0.4, 0.65],
          container: 'shaker_pepper',
        },
      },
      {
        id: 'skewer',
        label: 'Monte os espetinhos',
        config: { technique: 'assemble', layers: ['skewer_raw'] },
      },
      {
        id: 'grill',
        label: 'Grelhe os espetinhos',
        chef: 'Na grelha, vire quando dourar.',
        weight: 2,
        config: { technique: 'flip', ingredient: 'skewer_raw', sides: 2, rounds: 2 },
      },
      {
        id: 'plate',
        label: 'Monte o prato',
        config: {
          technique: 'plate',
          main: ['skewer_cooked'],
          extras: ['potato_fries', 'choclo_kernels'],
        },
      },
    ],
    pageId: 'pagina_anticuchos',
    unlock: 'page',
    output: 'meal_anticuchos',
    narrative: { sharedMeal: true },
  },
  {
    id: 'chicha_morada',
    name: 'Chicha Morada',
    kind: 'bebida',
    frame: 7,
    description: 'Bebida de milho roxo fervido com abacaxi, canela e cravo, servida gelada.',
    ingredients: req('purple_corn', 'pineapple', 'cinnamon', 'cloves', 'lime', 'sugar'),
    difficulty: 2,
    instructions: [
      'Corte o abacaxi.',
      'Coloque milho roxo, abacaxi, canela e cravo na panela.',
      'Ferva em fogo médio.',
      'Esprema o limão e adoce.',
      'Misture e sirva no copo.',
    ],
    steps: [
      {
        id: 'gather',
        label: 'Separe os ingredientes',
        config: {
          technique: 'select_ingredients',
          pick: ['purple_corn', 'pineapple', 'cinnamon', 'cloves', 'lime', 'sugar'].map((id) => ({
            id,
          })),
          decoys: ['salt', 'beef'],
        },
      },
      {
        id: 'cut_pineapple',
        label: 'Corte o abacaxi',
        config: { technique: 'cut', ingredient: 'pineapple', pattern: 'pieces', cuts: 3 },
      },
      {
        id: 'pot',
        label: 'Tudo na panela',
        config: {
          technique: 'add_ingredients',
          ingredients: ['purple_corn', 'pineapple_pieces', 'cinnamon', 'cloves'],
          orders: [],
          vessel: 'pot',
        },
      },
      {
        id: 'boil',
        label: 'Ferva em fogo médio',
        weight: 1.5,
        config: {
          technique: 'heat_control',
          ingredients: ['chicha'],
          target: 'medium',
          seconds: 7,
          vessel: 'pot',
        },
      },
      {
        id: 'squeeze',
        label: 'Esprema o limão',
        config: { technique: 'squeeze', ingredient: 'lime', fruits: 1, target: [0.5, 0.78] },
      },
      {
        id: 'sweeten',
        label: 'Adoce',
        config: {
          technique: 'season',
          ingredient: 'sugar',
          target: [0.35, 0.6],
          container: 'shaker_salt',
        },
      },
      {
        id: 'stir',
        label: 'Misture',
        config: {
          technique: 'mix',
          ingredients: ['chicha'],
          sequence: ROUND,
          turns: 1,
          vessel: 'pot',
          result: 'chicha',
        },
      },
      {
        id: 'pour',
        label: 'Sirva no copo',
        config: { technique: 'pour', liquid: 'chicha', target: [0.7, 0.9] },
      },
    ],
    pageId: 'pagina_chicha_morada',
    unlock: 'page',
    output: 'meal_chicha_morada',
    narrative: { sharedMeal: true },
    note: 'Sem álcool: a cor vem do milho roxo andino.',
  },
  {
    id: 'pisco_sour',
    name: 'Pisco Sour',
    kind: 'bebida',
    frame: 8,
    description: 'Pisco batido com limão, açúcar e clara de ovo, com gotas de amargo na espuma.',
    ingredients: req('pisco', 'lime', 'sugar', 'egg_white', 'bitters'),
    difficulty: 2,
    instructions: [],
    steps: [],
    pageId: 'pagina_pisco_sour',
    unlock: 'page',
    output: 'meal_pisco_sour',
  },
  {
    id: 'carbonara',
    name: 'Spaghetti alla Carbonara',
    kind: 'prato',
    frame: 9,
    description: 'O clássico romano: massa, guanciale crocante, ovos, pecorino e muita pimenta.',
    ingredients: req('spaghetti', 'guanciale', ['eggs', 2], 'pecorino', 'black_pepper', 'salt'),
    difficulty: 3,
    instructions: [
      'Separe espaguete, guanciale, ovos, pecorino, pimenta e sal.',
      'Ferva a água e salgue.',
      'Cozinhe o espaguete al dente.',
      'Corte o guanciale em pedaços e doure sem pressa.',
      'Bata os ovos com o pecorino e a pimenta.',
      'Fogo desligado: junte a massa ao guanciale e depois o creme.',
      'Sirva com mais pecorino e pimenta.',
    ],
    steps: [
      {
        id: 'gather',
        label: 'Separe os ingredientes',
        config: {
          technique: 'select_ingredients',
          pick: [
            { id: 'spaghetti' },
            { id: 'guanciale' },
            { id: 'eggs', count: 2 },
            { id: 'pecorino' },
            { id: 'black_pepper' },
            { id: 'salt' },
          ],
          decoys: ['queso_fresco', 'lime', 'cilantro', 'soy_sauce'],
        },
      },
      {
        id: 'boil_water',
        label: 'Ferva a água',
        config: {
          technique: 'heat_control',
          ingredients: [],
          target: 'high',
          seconds: 3,
          vessel: 'pot',
        },
      },
      {
        id: 'salt_water',
        label: 'Salgue a água',
        config: {
          technique: 'season',
          ingredient: 'salt',
          target: [0.35, 0.6],
          container: 'shaker_salt',
        },
      },
      {
        id: 'cook_pasta',
        label: 'Cozinhe o espaguete al dente',
        weight: 1.5,
        config: {
          technique: 'heat_control',
          ingredients: ['spaghetti'],
          cooked: 'spaghetti_cooked',
          target: 'high',
          seconds: 6,
          vessel: 'pot',
        },
      },
      {
        id: 'cut_guanciale',
        label: 'Corte o guanciale',
        config: { technique: 'cut', ingredient: 'guanciale', pattern: 'pieces', cuts: 4 },
      },
      {
        id: 'brown_guanciale',
        label: 'Doure o guanciale',
        weight: 1.5,
        config: {
          technique: 'heat_control',
          ingredients: ['guanciale'],
          cooked: 'guanciale_crispy',
          target: 'medium',
          seconds: 6,
          vessel: 'pan',
        },
      },
      {
        id: 'beat_eggs',
        label: 'Bata os ovos com o pecorino',
        config: {
          technique: 'mix',
          ingredients: ['eggs', 'pecorino', 'black_pepper'],
          sequence: ROUND,
          turns: 2,
          vessel: 'bowl',
          result: 'carbonara_cream',
        },
      },
      {
        id: 'combine',
        label: 'Junte tudo, fogo desligado',
        weight: 1.5,
        config: {
          technique: 'add_ingredients',
          ingredients: ['spaghetti_cooked', 'carbonara_cream'],
          orders: [['spaghetti_cooked', 'carbonara_cream']],
          vessel: 'pan',
          hint: 'Fogo desligado: primeiro a massa, depois o creme.',
        },
      },
      {
        id: 'plate',
        label: 'Sirva',
        config: {
          technique: 'plate',
          main: ['carbonara'],
          extras: ['pecorino_grated', 'black_pepper'],
        },
      },
    ],
    pageId: 'pagina_carbonara',
    unlock: 'found',
    kitchens: ['luis_apartment', 'babi_apartment'],
    secret: true,
    output: 'meal_carbonara',
    narrative: { sharedMeal: true },
    note: 'Em Roma, a carbonara não leva creme de leite: o creme é de ovo e queijo.',
  },
];

export const RECIPE_IDS = RECIPES.map((r) => r.id);

/** The restaurant's own dishes (its menu): everything that is not a secret recipe. */
export const MENU_RECIPES: readonly RecipeDefinition[] = RECIPES.filter((r) => !r.secret);

export function recipeById(id: string): RecipeDefinition | undefined {
  return RECIPES.find((r) => r.id === id);
}

/** The equipment a recipe needs (derived from its steps). */
export function recipeEquipment(recipe: RecipeDefinition): Equipment[] {
  const out = new Set<Equipment>();
  for (const s of recipe.steps) {
    const e = equipmentFor(s.config);
    if (e) out.add(e);
  }
  return [...out];
}

/** Distinct technique ids of a recipe, in order of first use. */
export function recipeTechniques(recipe: RecipeDefinition): string[] {
  return [...new Set(recipe.steps.map((s) => s.config.technique))];
}

export function isPlayable(recipe: RecipeDefinition): boolean {
  return recipe.steps.length > 0;
}

// --- pages -------------------------------------------------------------------------------

/** A lost page of the chef's notebook. Where pages are found is configured in cooking/pages.ts. */
export interface RecipePage {
  id: string;
  recipeId: string;
  title: string;
}

export const RECIPE_PAGES: readonly RecipePage[] = RECIPES.map((r) => ({
  id: r.pageId,
  recipeId: r.id,
  title: `Página: ${r.name}`,
}));

export function pageById(id: string): RecipePage | undefined {
  return RECIPE_PAGES.find((p) => p.id === id);
}

// --- progress ----------------------------------------------------------------------------

/** Stages are only for display; the flags stay independent (any order works). */
export type RecipeStage = 'unknown' | 'discovered' | 'page_recovered' | 'learned' | 'prepared';

export interface RecipeProgress extends RecipeProgressSave {
  /** Derived from the inventory, never stored. */
  ingredientsAvailable: boolean;
  stage: RecipeStage;
}

const NO_PROGRESS: RecipeProgressSave = {
  discovered: false,
  pageRecovered: false,
  learned: false,
  timesCooked: 0,
  bestResult: null,
};

export type Inventory = Readonly<Record<string, number>>;

export function missingIngredients(recipe: RecipeDefinition, inventory: Inventory): string[] {
  return recipe.ingredients.filter((i) => (inventory[i.id] ?? 0) < i.amount).map((i) => i.id);
}

export function recipeProgress(
  recipe: RecipeDefinition,
  saved: Readonly<Record<string, RecipeProgressSave>>,
  inventory: Inventory,
): RecipeProgress {
  const p = saved[recipe.id] ?? NO_PROGRESS;
  const stage: RecipeStage =
    p.timesCooked > 0
      ? 'prepared'
      : p.learned
        ? 'learned'
        : p.pageRecovered
          ? 'page_recovered'
          : p.discovered
            ? 'discovered'
            : 'unknown';
  return { ...p, ingredientsAvailable: missingIngredients(recipe, inventory).length === 0, stage };
}

/** What the menu and the recipe book may show about a recipe. */
export interface RecipeView {
  recipe: RecipeDefinition;
  progress: RecipeProgress;
  /**
   * The chef's dishes are always known (the menu shows them all); only a secret recipe (the
   * carbonara) is a dark silhouette and "???" until found.
   */
  silhouette: boolean;
  title: string;
  /** Instructions appear only once learned (seeing a dish is not learning it). */
  instructions: readonly string[] | null;
}

export function recipeView(
  recipe: RecipeDefinition,
  saved: Readonly<Record<string, RecipeProgressSave>>,
  inventory: Inventory,
): RecipeView {
  const progress = recipeProgress(recipe, saved, inventory);
  const known = !recipe.secret || progress.discovered || progress.pageRecovered || progress.learned;
  return {
    recipe,
    progress,
    silhouette: !known,
    title: known ? recipe.name : '???',
    instructions: progress.learned ? recipe.instructions : null,
  };
}

type RestaurantDraft = Pick<SaveData, 'restaurant'>;

function entry(draft: RestaurantDraft, id: string): RecipeProgressSave {
  const recipes = draft.restaurant.recipes;
  recipes[id] ??= { ...NO_PROGRESS };
  return recipes[id];
}

/** Marks a dish as seen (menu, table, TV...). Does NOT teach it. True the first time. */
export function discoverRecipe(draft: RestaurantDraft, id: string): boolean {
  if (!recipeById(id)) return false;
  const e = entry(draft, id);
  if (e.discovered) return false;
  e.discovered = true;
  return true;
}

/** A lost page was found (any order). Also discovers the dish. True the first time. */
export function recoverPage(draft: RestaurantDraft, pageId: string): boolean {
  const page = pageById(pageId);
  if (!page) return false;
  const e = entry(draft, page.recipeId);
  if (e.pageRecovered) return false;
  e.pageRecovered = true;
  e.discovered = true;
  return true;
}

/** Recipes whose page was found but not yet returned to the chef. */
export function pagesToReturn(saved: Readonly<Record<string, RecipeProgressSave>>): string[] {
  return RECIPE_IDS.filter((id) => saved[id]?.pageRecovered && !saved[id]?.learned);
}

/** Returning a recovered page to the chef unlocks its instructions. True when it did. */
export function learnRecipe(draft: RestaurantDraft, id: string): boolean {
  const e = draft.restaurant.recipes[id];
  if (!e?.pageRecovered || e.learned) return false;
  e.learned = true;
  return true;
}

/**
 * The chef teaches a recipe directly (the first one, Ceviche Peruano): the page is his, so it
 * counts as recovered and learned at once. True the first time.
 */
export function teachRecipe(draft: RestaurantDraft, id: string): boolean {
  if (!recipeById(id)) return false;
  const e = entry(draft, id);
  if (e.learned) return false;
  e.discovered = true;
  e.pageRecovered = true;
  e.learned = true;
  return true;
}

/** Adds ingredients (chef's gift, ingredient sources, rewards). Unknown ids are ignored. */
export function addIngredients(
  draft: Pick<SaveData, 'inventory'>,
  items: Readonly<Record<string, number>>,
): void {
  for (const [id, n] of Object.entries(items)) {
    if (!ingredientById(id) || !(n > 0)) continue;
    draft.inventory.ingredients[id] = Math.min(
      999,
      (draft.inventory.ingredients[id] ?? 0) + Math.floor(n),
    );
  }
}
