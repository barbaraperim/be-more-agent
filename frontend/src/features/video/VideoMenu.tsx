import { useCallback, useEffect, useRef } from 'react';
import { z } from 'zod';
import { videoItem, type VideoItem } from '../../protocol/events';
import { buttons } from '../../services/input';
import { ScreenApiError, screenCall } from '../../services/screenApi';
import { KeyboardView } from '../settings/KeyboardView';
import {
  MENU,
  menuButton,
  menuTap,
  playFailed,
  searchAnswered,
  searchError,
  type MenuStep,
  type MenuView,
} from './videoMenu';
import './video.css';

/** The backend's side of the menu (app/api/video.py): only this screen may call it. */
export interface VideoMenuApi {
  search(query: string): Promise<VideoItem[]>;
  play(index: number): Promise<void>;
}

const found = z.object({ items: z.array(videoItem).max(10) });

export const videoMenuApi: VideoMenuApi = {
  search: async (query) => found.parse(await screenCall('/api/video/search', { query })).items,
  play: async (index) => {
    await screenCall('/api/video/play', { index });
  },
};

function codeOf(err: unknown): string {
  if (err instanceof ScreenApiError) return err.code;
  return err instanceof TypeError ? 'no_network' : 'unavailable'; // fetch failed / bad answer
}

/**
 * The video mode's menu (docs/video-mode.md): search by typing on BMO's keyboard, pick one of
 * the results, and it plays (the backend opens the list). Hidden, like the video, while
 * BMO's face is needed; the buttons then belong to the conversation.
 */
export function VideoMenu({
  view,
  setView,
  blocked,
  onLeave,
  onTalk,
  api = videoMenuApi,
}: {
  view: MenuView;
  setView: (update: MenuView | ((view: MenuView) => MenuView)) => void;
  blocked: boolean;
  onLeave: () => void;
  onTalk: () => void;
  api?: VideoMenuApi;
}) {
  const latest = useRef({ view, blocked, onLeave, onTalk, api });
  latest.current = { view, blocked, onLeave, onTalk, api };

  const run = useCallback(
    (step: MenuStep) => {
      latest.current.view = step.view; // a second press before the next render sees it
      setView(step.view);
      const effect = step.effect;
      const now = latest.current;
      if (effect.kind === 'leave') now.onLeave();
      else if (effect.kind === 'talk') now.onTalk();
      else if (effect.kind === 'search') {
        now.api.search(effect.query).then(
          (items) => setView((v) => searchAnswered(v, effect.id, { items })),
          (err: unknown) => setView((v) => searchAnswered(v, effect.id, { code: codeOf(err) })),
        );
      } else if (effect.kind === 'play') {
        // On success the backend sends the list and the player replaces this menu.
        now.api
          .play(effect.index)
          .catch((err: unknown) => setView((v) => playFailed(v, codeOf(err))));
      }
    },
    [setView],
  );

  useEffect(
    () =>
      buttons.subscribe((button, action) => {
        if (action !== 'press' || latest.current.blocked) return;
        run(menuButton(latest.current.view, button));
      }),
    [run],
  );

  const tap = (t: Parameters<typeof menuTap>[1]) => {
    if (!latest.current.blocked) run(menuTap(latest.current.view, t));
  };

  return (
    <div
      className={blocked ? 'video-menu video-hidden' : 'video-menu'}
      role="region"
      aria-label="Vídeos"
      aria-hidden={blocked || undefined}
    >
      {view.screen === 'menu' && (
        <>
          <h2 className="video-menu-title">Vídeos</h2>
          <ul className="video-menu-list">
            {MENU.map((item, i) => (
              <li
                key={item.id}
                className={i === view.index ? 'selected' : undefined}
                onClick={() => tap({ kind: 'item', index: i })}
              >
                {item.label}
              </li>
            ))}
          </ul>
          <p className="video-menu-hint">▲ ▼: escolher · A: abrir · △: falar · B: voltar</p>
        </>
      )}
      {view.screen === 'keyboard' && (
        <>
          <h2 className="video-menu-title">Buscar vídeo</h2>
          <KeyboardView
            state={view.keyboard}
            secret={false}
            label="Busca"
            onTap={(row, col) => tap({ kind: 'key', row, col })}
          />
          <p className="video-menu-hint">
            ✚: mover · A: tecla · △: apagar · OK: buscar · B: voltar
          </p>
        </>
      )}
      {view.screen === 'searching' && (
        <>
          <h2 className="video-menu-title">Buscando “{view.query}”…</h2>
          <p className="video-menu-hint">B: voltar</p>
        </>
      )}
      {view.screen === 'results' && (
        <>
          <h2 className="video-menu-title">“{view.query}”</h2>
          <ul className="video-menu-list">
            {view.items.map((item, i) => (
              <li
                key={item.id}
                className={i === view.index ? 'selected' : undefined}
                onClick={() => tap({ kind: 'result', index: i })}
              >
                <span className="video-result-title">{item.title}</span>
                {item.channel && <span className="video-result-channel">{item.channel}</span>}
              </li>
            ))}
          </ul>
          <p className="video-menu-hint">▲ ▼: escolher · A: assistir · △: falar · B: voltar</p>
        </>
      )}
      {view.screen === 'error' && (
        <>
          <h2 className="video-menu-title">“{view.query}”</h2>
          <p className="video-menu-error" role="alert">
            {searchError(view.code)}
          </p>
          <p className="video-menu-hint">A: tentar de novo · B: voltar</p>
        </>
      )}
    </div>
  );
}
