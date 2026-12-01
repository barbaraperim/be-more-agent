import Phaser from 'phaser';
import { getBridge } from '../core/createGame';
import {
  createTiledMap,
  getProperty,
  objectCenter,
  objectType,
  preloadTiledMap,
  type TiledMapAsset,
} from '../core/tiled';
import type { GameBridge } from '../core/types';
import { Player } from '../entities/Player';

const MAP: TiledMapAsset = {
  key: 'demo-map',
  url: 'assets/games/tilemaps/demo.json',
  tilesets: [
    { name: 'demo-tiles', key: 'demo-tiles', url: 'assets/games/tilesets/demo-tiles.png' },
  ],
};

/**
 * Workflow check, not a real game: loads a Tiled map, collides with tiles flagged
 * in Tiled, and spawns objects from the `Objects` layer by their type.
 */
export class DemoScene extends Phaser.Scene {
  private bridge!: GameBridge;
  private player!: Player;
  private hud!: Phaser.GameObjects.Text;
  private collected = 0;
  private total = 0;

  constructor() {
    super('demo');
  }

  preload(): void {
    preloadTiledMap(this, MAP);
  }

  create(): void {
    this.bridge = getBridge(this);
    this.collected = 0;
    makePlaceholderTextures(this);

    const tiled = createTiledMap(this, MAP);
    const { widthInPixels: w, heightInPixels: h } = tiled.map;
    this.physics.world.setBounds(0, 0, w, h);
    this.cameras.main.setBounds(0, 0, w, h);

    const objects = tiled.objects('Objects');
    const spawn = objects.find((o) => objectType(o) === 'spawn' && o.name === 'player');
    const start = spawn ? objectCenter(spawn) : { x: w / 2, y: h / 2 };
    this.player = new Player(this, start.x, start.y, 'demo-player', this.bridge.input);
    for (const layer of tiled.collisionLayers) this.physics.add.collider(this.player, layer);
    this.cameras.main.startFollow(this.player, true);

    const coins = this.physics.add.staticGroup();
    const npcs = this.physics.add.staticGroup();
    for (const obj of objects) {
      const { x, y } = objectCenter(obj);
      if (objectType(obj) === 'collectible') coins.create(x, y, 'demo-coin');
      if (objectType(obj) === 'npc') {
        const npc = npcs.create(x, y, 'demo-npc') as Phaser.Physics.Arcade.Sprite;
        npc.setData('message', getProperty(obj, 'message') ?? '...');
      }
    }
    this.total = coins.getLength();

    this.physics.add.overlap(this.player, coins, (_player, coin) => {
      (coin as Phaser.Physics.Arcade.Sprite).destroy();
      this.collected += 1;
      this.updateHud();
      if (this.collected === this.total) {
        this.time.delayedCall(600, () => this.bridge.end('completed', this.collected));
      }
    });
    this.physics.add.collider(this.player, npcs, (_player, npc) => {
      this.hud.setText(String((npc as Phaser.Physics.Arcade.Sprite).getData('message')));
    });

    this.hud = this.add
      .text(4, 2, '', { fontFamily: 'monospace', fontSize: '10px', color: '#ffffff' })
      .setScrollFactor(0)
      .setDepth(10);
    this.updateHud();
  }

  update(): void {
    this.player.move();
  }

  private updateHud(): void {
    this.hud.setText(`moedas ${this.collected}/${this.total}   B: sair`);
  }
}

/** Generated textures so the demo needs no sprite files. Replace with real sprites later. */
function makePlaceholderTextures(scene: Phaser.Scene): void {
  const make = (key: string, draw: (g: Phaser.GameObjects.Graphics) => void, size = 12) => {
    if (scene.textures.exists(key)) return;
    const g = scene.add.graphics();
    draw(g);
    g.generateTexture(key, size, size);
    g.destroy();
  };
  make('demo-player', (g) => {
    g.fillStyle(0x2b8a7e).fillRect(0, 0, 12, 12);
    g.fillStyle(0x10302b).fillRect(3, 3, 2, 2).fillRect(7, 3, 2, 2).fillRect(3, 8, 6, 1);
  });
  make('demo-coin', (g) => g.fillStyle(0xf5c542).fillCircle(4, 4, 4), 8);
  make('demo-npc', (g) => {
    g.fillStyle(0xd96b9c).fillRect(0, 0, 12, 12);
    g.fillStyle(0x3a1020).fillRect(3, 3, 2, 2).fillRect(7, 3, 2, 2);
  });
}
