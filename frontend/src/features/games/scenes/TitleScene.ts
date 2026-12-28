import Phaser from 'phaser';
import { TITLES_TEXT } from '../titles/titles';
import { RESUME_KEY, SESSION_KEY, getBridge, getSession } from '../core/createGame';
import type { GameBridge } from '../core/types';
import { PALETTE, UI_FONT } from '../overworld/config';
import { applySettingsChoice, settingsItems, type MenuItem } from '../overworld/settingsMenu';
import { ChoiceMenu, UI_DEPTH, bitmapText, drawPanel } from '../overworld/ui';
import { readLaunchOptions } from '../overworld/world';
import { resolveRestore } from '../state/checkpoint';
import { GameSession, MESSAGES, type SaveSummary } from '../state/session';
import { SAVE_SLOTS, slotLabel, type SlotId } from '../state/slots';
import { getLocation, locationOfScene, topLocationId } from '../worldmap/locations';
import { TITLE_SCENE, restoreEntry } from './ExplorationScene';

const LAUNCHED_KEY = 'bmo:launched';
/** Where a new adventure begins: Luís's bed (the prologue, docs/narrative-bible.md §7). */
const NEW_GAME_SCENE = 'luis_apartment_interior';
const NEW_GAME_ENTRY = { spawn: 'bedroom', wakeUp: true } as const;

const OUTFIT_NAMES: Readonly<Record<string, string>> = {
  finn: 'Guerreiro Aventureiro',
  russian: 'Guerreiro Vampiro Russo',
};

/**
 * Title screen: Continuar aventura / Nova aventura / Trocar de aventura / Configurações /
 * Voltar ao BMO, with a compact summary of the save (slot, outfit, last place, play time, last
 * saved). "Trocar de aventura" picks one of the two save slots (state/slots.ts). It never lists
 * memories, and secret places are shown by their public parent.
 *
 * When the save could not be read (corrupt everywhere, or from a newer game version), it shows
 * a recovery screen instead of touching the files. `?map=` (dev) skips it.
 */
export class TitleScene extends Phaser.Scene {
  private bridge!: GameBridge;
  private session: GameSession | null = null;
  private menu!: ChoiceMenu;
  private resolveChoice: ((id: string | null) => void) | null = null;
  private info!: Phaser.GameObjects.BitmapText;
  private panel!: Phaser.GameObjects.Graphics;

  constructor() {
    super(TITLE_SCENE);
  }

  preload(): void {
    if (!this.cache.bitmapFont.exists(UI_FONT.key)) {
      this.load.bitmapFont(UI_FONT.key, UI_FONT.png, UI_FONT.xml);
    }
  }

  create(): void {
    this.bridge = getBridge(this);
    this.session = getSession(this);
    const launch = readLaunchOptions(window.location.search);
    const firstLaunch = !this.registry.get(LAUNCHED_KEY);
    this.registry.set(LAUNCHED_KEY, true);
    if (
      firstLaunch &&
      launch.map &&
      launch.map !== TITLE_SCENE &&
      this.game.scene.keys[launch.map]
    ) {
      this.scene.start(launch.map, { spawn: launch.spawn ?? undefined });
      return;
    }

    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor('#1d2b2a');
    const g = this.add.graphics();
    // A quiet starry backdrop (static: no per-frame work on the Pi).
    for (let i = 0; i < 40; i++) {
      g.fillStyle(0xfbf6ea, 0.2 + ((i * 37) % 10) / 20).fillRect(
        (i * 97) % width,
        (i * 53) % (height - 60),
        1,
        1,
      );
    }
    bitmapText(this, width / 2, 26, 'Be More Affection')
      .setOrigin(0.5, 0)
      .setScale(2)
      .setTint(0xf2c14e);
    // the text stays inside its panel (the left half; menus open on the right)
    this.info = bitmapText(this, 12, 70)
      .setTint(PALETTE.paper)
      .setMaxWidth(width / 2 - 20);
    this.panel = this.add.graphics().setDepth(-1);
    this.menu = new ChoiceMenu(this, UI_DEPTH + 1);

    const unsubscribe = this.bridge.input.subscribe((button, action) => {
      if (action !== 'press' || !this.resolveChoice) return;
      // START (holding the triangle) is the pause in the game; here it would cancel, and at the
      // top that leaves the game. B is the way back.
      if (button === 'start') return;
      const result = this.menu.press(button);
      if (result.type === 'select' || result.type === 'cancel') {
        const resolve = this.resolveChoice;
        this.resolveChoice = null;
        this.menu.close();
        resolve(result.type === 'select' ? result.item.id : null);
      }
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, unsubscribe);
    void this.run();
  }

  private choose(items: MenuItem[], title: string, cursor = 0): Promise<string | null> {
    this.menu.open(items, { title, placement: 'dialogue', cursor });
    return new Promise((resolve) => {
      this.resolveChoice = resolve;
    });
  }

  private async run(): Promise<void> {
    const session = this.session;
    if (session && session.status !== 'ready') {
      await this.recoveryScreen(session);
      return;
    }
    // "BMO, continua a aventura": straight back to where the save left off (once).
    if (this.registry.get(RESUME_KEY)) {
      this.registry.set(RESUME_KEY, false);
      if (session?.hasProgress()) return this.continueGame(session);
    }
    for (;;) {
      const hasSave = session?.hasProgress() ?? false;
      this.showSummary(hasSave);
      const choice = await this.choose(
        [
          ...(hasSave ? [{ id: 'continue', label: 'Continuar aventura' }] : []),
          { id: 'new', label: 'Nova aventura' },
          { id: 'slots', label: 'Trocar de aventura' },
          { id: 'settings', label: 'Configurações' },
          { id: 'exit', label: 'Voltar ao BMO' },
        ],
        'Menu',
      );
      if (choice === 'continue' && session) return this.continueGame(session);
      if (choice === 'new') {
        if (await this.startNewGame(hasSave)) return;
        continue;
      }
      if (choice === 'settings' && session) {
        await this.settingsMenu(session);
        continue;
      }
      if (choice === 'slots' && session) {
        if (await this.slotMenu(session)) return;
        continue;
      }
      if (choice === 'exit' || choice === null) {
        await session?.scheduler.flush('exit');
        this.bridge.end('exited');
        return;
      }
    }
  }

  private showSummary(hasSave: boolean): void {
    const lines: string[] = [];
    for (const notice of this.session?.notices.splice(0) ?? []) {
      if (notice.kind === 'recovered') lines.push(notice.message, '');
    }
    if (this.session) lines.push(slotLabel(this.session.slot), '');
    if (this.session && hasSave) {
      const s = this.session.summary();
      lines.push(
        `Roupa: ${OUTFIT_NAMES[s.outfit ?? 'finn'] ?? 'Guerreiro Aventureiro'}`,
        ...(s.title ? [TITLES_TEXT.summary(s.title)] : []),
        `Último local: ${placeName(s.scene, s.lastLocation)}`,
        `Tempo de jogo: ${formatPlaytime(s.playtimeMs)}`,
        `Salvo em: ${formatDate(s.savedAt)}`,
        `Locais descobertos: ${s.locationsDiscovered}/${s.locationsTotal}`,
        `Memórias descobertas: ${s.memories.found}/${s.memories.total}`,
      );
    } else {
      lines.push('Nenhuma aventura salva ainda.');
    }
    this.showInfo(lines.join('\n'));
  }

  /** The text on the left, its panel redrawn to fit it. */
  private showInfo(text: string): void {
    this.info.setText(text);
    this.panel.clear();
    drawPanel(this.panel, 6, 64, this.scale.width / 2 - 4, this.info.height + 12, 0x2a3b39);
  }

  private continueGame(session: GameSession): void {
    const target = resolveRestore(session.store.data, (k) => Boolean(this.game.scene.keys[k]));
    this.scene.start(target.scene, restoreEntry(target));
  }

  /** Replacing progress needs explicit confirmation; the old adventure is backed up first. */
  private async startNewGame(hasSave: boolean): Promise<boolean> {
    if (hasSave) {
      this.showInfo(MESSAGES.newGameConfirm);
      const confirm = await this.choose(
        [
          { id: 'no', label: 'Não' },
          { id: 'yes', label: 'Sim, começar uma nova' },
        ],
        'Nova aventura',
      );
      if (confirm !== 'yes') return false;
    }
    if (this.session && !(await this.session.newGame())) {
      this.showInfo(MESSAGES.saveFailed);
      return false;
    }
    this.scene.start(NEW_GAME_SCENE, NEW_GAME_ENTRY);
    return true;
  }

  /**
   * The two adventures, each with its play time (or "vazia"). Picking another one saves the
   * current adventure, opens the chosen slot and restarts the title screen on it.
   * Returns true when the scene restarted.
   */
  private async slotMenu(session: GameSession): Promise<boolean> {
    this.showInfo('Carregando...');
    const previews = await Promise.all(SAVE_SLOTS.map((s) => session.previewSlot(s.id)));
    const items = SAVE_SLOTS.map((s, i) => ({
      id: s.id,
      label: `${s.label}: ${slotLine(previews[i] ?? null)}${s.id === session.slot ? ' (atual)' : ''}`,
    }));
    this.showInfo('Cada aventura tem o seu próprio progresso.');
    const cursor = Math.max(
      0,
      SAVE_SLOTS.findIndex((s) => s.id === session.slot),
    );
    const choice = await this.choose(
      [...items, { id: 'back', label: 'Voltar' }],
      'Trocar de aventura',
      cursor,
    );
    const slot = SAVE_SLOTS.find((s) => s.id === choice)?.id;
    if (!slot || slot === session.slot) return false;
    this.showInfo(`Abrindo ${slotLabel(slot)}...`);
    const next = await GameSession.switchSlot(slot as SlotId);
    next.resume();
    this.registry.set(SESSION_KEY, next);
    this.scene.restart();
    return true;
  }

  private async settingsMenu(session: GameSession): Promise<void> {
    let cursor = 0;
    for (;;) {
      const items = settingsItems(session.settings);
      const choice = await this.choose(items, 'Configurações', cursor);
      cursor = Math.max(
        0,
        items.findIndex((i) => i.id === choice),
      );
      if (!applySettingsChoice(session.settings, choice)) return;
    }
  }

  /** Nothing is deleted here: the files stay for recovery (backend `corrupted/` folder). */
  private async recoveryScreen(session: GameSession): Promise<void> {
    const notice = session.notices.find((n) => n.kind === session.status);
    this.showInfo(notice?.message ?? MESSAGES.unrecoverable);
    for (;;) {
      const canStartOver = session.status === 'unrecoverable';
      const choice = await this.choose(
        [
          ...(canStartOver ? [{ id: 'new', label: 'Começar nova aventura' }] : []),
          { id: 'exit', label: 'Voltar ao BMO' },
        ],
        'Recuperação',
      );
      if (choice === 'new' && canStartOver) {
        this.showInfo('Os arquivos antigos continuam guardados. Começar uma nova aventura?');
        const ok = await this.choose(
          [
            { id: 'no', label: 'Não' },
            { id: 'yes', label: 'Sim' },
          ],
          'Nova aventura',
        );
        if (ok === 'yes' && (await session.startOverAfterFailure())) {
          this.scene.start(NEW_GAME_SCENE, NEW_GAME_ENTRY);
          return;
        }
        continue;
      }
      this.bridge.end('exited');
      return;
    }
  }
}

function placeName(scene: string | null, lastLocation: string | null): string {
  // Interiors are places themselves; in the town, the last area Luís walked into.
  const location =
    (scene ? locationOfScene(scene) : undefined) ??
    (lastLocation ? getLocation(lastLocation) : undefined);
  if (!location) return 'Cidade';
  // Secret places show their public parent (the save summary never reveals secrets).
  const shown = location.secret ? getLocation(topLocationId(location.id)) : location;
  return shown && !shown.secret ? (shown.shortName ?? shown.name) : '—';
}

/** "3h 20min, Cidade" or "vazia" (slot picker). */
function slotLine(summary: SaveSummary | null): string {
  if (!summary) return 'vazia';
  return `${formatPlaytime(summary.playtimeMs)}, ${placeName(summary.scene, summary.lastLocation)}`;
}

export function formatPlaytime(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}min` : `${m}min`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
