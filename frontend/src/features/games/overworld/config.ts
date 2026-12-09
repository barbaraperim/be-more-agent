import type { ButtonName } from '../../../protocol/events';
import type { CharacterId } from '../characters/types';
import type { TiledMapAsset } from '../core/tiled';
import type { LocationId } from './world';

/**
 * Overworld configuration. Art is loaded by key/URL from here (characters from
 * characters/registry.ts), so swapping the tileset, sprites or font never touches gameplay code.
 */
export const OVERWORLD_MAP: TiledMapAsset = {
  key: 'overworld-map',
  url: 'assets/games/tilemaps/overworld.json',
  tilesets: [
    {
      name: 'overworld-tiles',
      key: 'overworld-tiles',
      url: 'assets/games/tilesets/overworld-tiles.png',
    },
  ],
};

/** The playable character (see characters/registry.ts for the cast and their sheets). */
export const PLAYER_CHARACTER: CharacterId = 'luis';

export const UI_FONT = {
  key: 'bmo-pixel',
  png: 'assets/games/fonts/bmo-pixel.png',
  xml: 'assets/games/fonts/bmo-pixel.xml',
  /** Native size: render at this size (or integer multiples) to stay pixel-perfect. */
  size: 11,
  lineHeight: 12,
} as const;

/** Where a new game starts. Must match the name of a point in the `Spawns` layer. */
export const DEFAULT_SPAWN_ID: LocationId = 'luis_apartment';

/** Tile layers by role (names must match the Tiled layers). */
export const TILE_LAYERS = {
  collisions: 'Collisions',
  abovePlayer: 'AbovePlayer',
  /** The player is drawn just above this layer. */
  belowPlayer: 'Decorations',
} as const;

/**
 * Which BMO button does what while exploring (change a mapping here, not in the scenes).
 * The physical BMO has a D-pad, a red button (A), a green one (B) and a blue triangle:
 * a tap on the triangle is SELECT, holding it is START (services/input.ts). On a keyboard:
 * A = Z/Space, B = X/Esc, triangle = Enter, Q or M (hold for START).
 */
export const ACTION_BUTTONS = {
  interact: 'a',
  back: 'b',
  /** START: the pause menu (Continuar, Salvar progresso, Mapa, Memórias, Roupas...). */
  pause: 'start',
  worldMap: 'select',
} as const satisfies Record<string, ButtonName>;

/** How far in front of the player's feet we look for something to interact with. */
export const INTERACT_REACH = 12;
/** Show a landmark's name when the player comes this close (px). */
export const LANDMARK_RADIUS = 40;

export const PALETTE = {
  ink: 0x2e2a33,
  paper: 0xfbf6ea,
  paperShade: 0xe8dfc9,
  accent: 0xd6453a,
  muted: 0x7a6a58,
} as const;
