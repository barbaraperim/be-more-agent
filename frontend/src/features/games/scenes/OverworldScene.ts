import { DEFAULT_NPCS, NPC_LAYER, parseNpcObjects, placeAnchoredNpcs } from '../characters/npcs';
import { Npc } from '../entities/Npc';
import { sceneMaySpawnNpc } from '../companions/state';
import { DEFAULT_SPAWN_ID, OVERWORLD_MAP, TILE_LAYERS } from '../overworld/config';
import { OBJECT_LAYERS, shapeBounds, type Interaction } from '../overworld/world';
import { photoMemoryFor } from '../state/memories';
import { FORTIES, MURAL } from '../unesp/content';
import { MuralView } from '../unesp/views';
import { ExplorationScene } from './ExplorationScene';

/**
 * Be More Affection — the explorable town. Walk with the D-pad, talk/enter with A,
 * START opens the outfit menu, SELECT opens the Mapa de Aventuras, B exits.
 * Doors whose interior exists (e.g. Residencial Up Club) lead into it.
 */
export class OverworldScene extends ExplorationScene {
  private muralView: MuralView | null = null;

  constructor() {
    super({
      key: 'overworld',
      map: OVERWORLD_MAP,
      layers: { collisions: TILE_LAYERS.collisions, belowPlayer: TILE_LAYERS.belowPlayer },
      objectLayers: OBJECT_LAYERS,
      defaultSpawn: DEFAULT_SPAWN_ID,
      bigBanners: true,
      landmarks: true,
      fogOfWar: true,
    });
  }

  protected override async interact(interaction: Interaction): Promise<void> {
    if (interaction.id === MURAL.id) return this.mural();
    if (interaction.id === 'unesp_40s_sign') return this.say(FORTIES.sign.title, FORTIES.sign.text);
    if (interaction.id === 'unesp_40s_classroom') {
      return this.say(FORTIES.classroom.title, [...FORTIES.classroom.text]);
    }
    // Places that hold one of the owner's photo memories (Goethe, the park map sign...).
    const memory = interaction.kind === 'interactable' ? photoMemoryFor(interaction.id) : null;
    if (memory) {
      await super.interact(interaction);
      const choice = await this.choose(
        [
          { id: 'remember', label: 'Relembrar um momento' },
          { id: 'leave', label: 'Sair' },
        ],
        { title: interaction.name },
      );
      if (choice === 'remember') await this.rememberMoment(memory);
      return;
    }
    return super.interact(interaction);
  }

  protected override onLeave(): void {
    this.muralView?.close();
    this.muralView = null;
    super.onLeave();
  }

  /** The 40s mural: a personal Easter egg (Luís's drawing, signed @aragaios). Optional. */
  private async mural(): Promise<void> {
    const choice = await this.choose(
      [
        { id: 'look', label: MURAL.options.look },
        { id: 'signature', label: MURAL.options.signature },
        { id: 'leave', label: MURAL.options.leave },
      ],
      { title: MURAL.title },
    );
    if (choice === 'look') {
      this.save.update((d) => {
        d.library.muralSeen = true;
      });
      await this.say(MURAL.title, MURAL.look);
      this.muralView ??= new MuralView(this);
      const view = this.muralView;
      await view.open();
      for (;;) {
        const button = await this.waitForButton(['a', 'b', 'select', 'start']);
        if (!view.press(button)) break;
      }
      view.close();
      await this.say(MURAL.title, MURAL.context);
      if (MURAL.thought) await this.say('Luís', MURAL.thought);
    } else if (choice === 'signature') {
      this.save.update((d) => {
        d.library.signatureSeen = true;
      });
      await this.say(MURAL.title, [`${MURAL.signatureIntro}\n${MURAL.signature}`]);
    }
  }

  protected override createContent(): void {
    this.drawParkMapSign();
    // NPCs: from the optional Tiled `NPCs` layer, else the defaults anchored to spawns.
    const map = this.tiled.map;
    const fromMap = parseNpcObjects(this.tiled.objects(NPC_LAYER)).filter((n) => !n.visitOnly);
    const isSolid = (tx: number, ty: number): boolean =>
      tx < 0 ||
      ty < 0 ||
      tx >= map.width ||
      ty >= map.height ||
      Boolean(this.collisionLayer?.getTileAt(tx, ty));
    // Babi and the cats are owned by their own systems: the CompanionManager places Babi
    // (her routine, or following Luís) and each cat lives only on its habitat map, so
    // neither ever appears twice (e.g. at the Golden Park door AND inside).
    const placements = (
      fromMap.length > 0
        ? fromMap
        : placeAnchoredNpcs(DEFAULT_NPCS, this.world.spawns, isSolid, map.tileWidth)
    ).filter((p) => sceneMaySpawnNpc(p.characterId, this.config.key));
    const npcs = placements.map((placement) => {
      const npc = new Npc(this, placement);
      npc.sprite.depthBase = this.characterDepth;
      return npc;
    });
    this.actors = npcs;
    const sprites = npcs.map((n) => n.sprite);
    if (sprites.length > 0) {
      this.physics.add.collider(this.hero, sprites);
      if (this.collisionLayer) this.physics.add.collider(sprites, this.collisionLayer);
    }
  }

  /**
   * The Villa Borghese map sign at the gate: no tile for it in the tileset, so it is drawn
   * (two posts, a white board with a green heart-shaped park). Pure decoration over its
   * Tiled `Interactive` zone; the interaction itself comes from the map.
   */
  private drawParkMapSign(): void {
    const sign = this.world.interactions.find((i) => i.id === 'villa_borghese_map_sign');
    if (!sign) return;
    const b = shapeBounds(sign.shape);
    const x = Math.round(b.x + b.width / 2);
    const foot = Math.round(b.y + b.height);
    const g = this.add.graphics().setDepth(this.characterDepth + foot / 100_000);
    g.fillStyle(0x000000, 0.18).fillEllipse(x, foot, 30, 5);
    g.fillStyle(0x2c2c30, 1)
      .fillRect(x - 13, foot - 22, 2, 22)
      .fillRect(x + 11, foot - 22, 2, 22);
    g.fillStyle(0x2c2c30, 1).fillRect(x - 15, foot - 36, 30, 18);
    g.fillStyle(0xf6f1e4, 1).fillRect(x - 14, foot - 35, 28, 16);
    g.fillStyle(0x3f8a46, 1)
      .fillRect(x - 13, foot - 34, 26, 1)
      .fillRect(x - 13, foot - 21, 26, 1);
    // The park, drawn as a little green heart.
    g.fillStyle(0x7cbf4a, 1)
      .fillCircle(x - 1, foot - 29, 3)
      .fillCircle(x + 4, foot - 29, 3)
      .fillTriangle(x - 4, foot - 28, x + 7, foot - 28, x + 1.5, foot - 22);
    g.fillStyle(0x9b5b3a, 1)
      .fillRect(x - 11, foot - 31, 3, 1)
      .fillRect(x - 11, foot - 28, 4, 1);
    g.fillStyle(0x9b5b3a, 1).fillRect(x - 11, foot - 25, 3, 1);
  }
}
