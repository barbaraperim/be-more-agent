import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { videoItem } from '../../protocol/events';
import { buttons } from '../../services/input';
import { ScreenApiError, screenCall } from '../../services/screenApi';
import { QrCode } from '../photos/QrCode';
import { KeyboardView } from '../settings/KeyboardView';
import {
  answered,
  loginDone,
  loginFailed,
  menuButton,
  menuError,
  menuItems,
  menuTap,
  playFailed,
  top,
  visibleRows,
  type AccountView,
  type MenuAnswer,
  type MenuRequest,
  type MenuState,
  type MenuStep,
  type MenuTap,
} from './videoMenu';
import './video.css';

/** The backend's side of the menu (app/api/video.py): only this screen may call it. */
export interface VideoMenuApi {
  /** Her account; null if this backend has none (never a token either way). */
  account(): Promise<AccountView | null>;
  login(): Promise<AccountView>;
  cancelLogin(): Promise<void>;
  disconnect(): Promise<void>;
  request(request: MenuRequest): Promise<MenuAnswer>;
  play(list: number, index: number): Promise<void>;
}

const accountView = z.object({
  configured: z.boolean(),
  connected: z.boolean(),
  status: z.enum(['idle', 'waiting', 'connected', 'denied', 'expired', 'failed']),
  lost: z.boolean(),
  login: z
    .object({
      code: z.string().max(32),
      url: z.string().max(200),
      seconds: z.number().nonnegative(),
    })
    .nullable(),
});
const status = z.object({ account: accountView.nullable() });
const videos = z.object({ list: z.number().int().positive(), items: z.array(videoItem).max(50) });
const playlists = z.object({
  items: z
    .array(z.object({ id: z.string(), title: z.string(), count: z.number().int().nonnegative() }))
    .max(50),
});
const channels = z.object({
  items: z.array(z.object({ id: z.string(), title: z.string() })).max(50),
});

export const videoMenuApi: VideoMenuApi = {
  account: async () => status.parse(await screenCall('/api/video/status')).account,
  login: async () => accountView.parse(await screenCall('/api/video/account/login', {})),
  cancelLogin: async () => {
    await screenCall('/api/video/account/cancel', {});
  },
  disconnect: async () => {
    await screenCall('/api/video/account/disconnect', {});
  },
  request: async (request) => {
    switch (request.kind) {
      case 'search': {
        const answer = await screenCall('/api/video/search', { query: request.query });
        return { kind: 'videos', ...videos.parse(answer) };
      }
      case 'playlists':
        return {
          kind: 'playlists',
          items: playlists.parse(await screenCall('/api/video/playlists')).items,
        };
      case 'channels':
        return {
          kind: 'channels',
          items: channels.parse(await screenCall('/api/video/subscriptions')).items,
        };
      case 'list': {
        const body = request.id ? { kind: request.list, id: request.id } : { kind: request.list };
        return { kind: 'videos', ...videos.parse(await screenCall('/api/video/list', body)) };
      }
    }
  },
  play: async (list, index) => {
    await screenCall('/api/video/play', { list, index });
  },
};

function codeOf(err: unknown): string {
  if (err instanceof ScreenApiError) return err.code;
  return err instanceof TypeError ? 'no_network' : 'unavailable'; // fetch failed / bad answer
}

/** How often the login screen asks whether she has allowed it on her phone. */
const LOGIN_POLL_MS = 2000;

/**
 * The video mode's menu (docs/video-mode.md): search by typing on BMO's keyboard or, with
 * her YouTube account connected, open one of her lists; pick a video and it plays (the
 * backend opens the list). Hidden, like the video, while BMO's face is needed; the buttons
 * then belong to the conversation.
 */
export function VideoMenu({
  state,
  setState,
  blocked,
  onLeave,
  onTalk,
  api = videoMenuApi,
  initialAccount = null,
}: {
  state: MenuState;
  setState: (update: MenuState | ((state: MenuState) => MenuState)) => void;
  blocked: boolean;
  onLeave: () => void;
  onTalk: () => void;
  api?: VideoMenuApi;
  /** Until the backend answers (the tests draw with one). */
  initialAccount?: AccountView | null;
}) {
  const [account, setAccount] = useState<AccountView | null>(initialAccount);
  const latest = useRef({ state, account, blocked, onLeave, onTalk, api });
  latest.current = { state, account, blocked, onLeave, onTalk, api };

  const refresh = useCallback(() => {
    latest.current.api.account().then(
      (a) => {
        latest.current.account = a;
        setAccount(a);
      },
      () => undefined, // the menu still searches; the next look may work
    );
  }, []);

  const run = useCallback(
    (next: MenuStep) => {
      latest.current.state = next.state; // a second press before the next render sees it
      setState(next.state);
      const effect = next.effect;
      const now = latest.current;
      switch (effect.kind) {
        case 'leave':
          now.onLeave();
          break;
        case 'talk':
          now.onTalk();
          break;
        case 'request':
          now.api.request(effect.request).then(
            (answer) => setState((s) => answered(s, effect.id, answer)),
            (err: unknown) => {
              const code = codeOf(err);
              setState((s) => answered(s, effect.id, { kind: 'error', code }));
              if (code === 'not_connected') refresh(); // Google dropped her login
            },
          );
          break;
        case 'play':
          // On success the backend sends the list and the player replaces this menu.
          now.api
            .play(effect.list, effect.index)
            .catch((err: unknown) => setState((s) => playFailed(s, codeOf(err))));
          break;
        case 'login':
          if (now.account) setAccount({ ...now.account, status: 'waiting', login: null });
          now.api.login().then(setAccount, (err: unknown) => {
            setState((s) => loginFailed(s, codeOf(err)));
            refresh();
          });
          break;
        case 'cancel_login':
          now.api.cancelLogin().then(refresh, refresh);
          break;
        case 'disconnect':
          if (now.account) setAccount({ ...now.account, connected: false, status: 'idle' });
          now.api.disconnect().then(refresh, refresh);
          break;
        case 'none':
          break;
      }
    },
    [setState, refresh],
  );

  useEffect(refresh, [refresh]);

  const screen = top(state);
  const loggingIn = screen.kind === 'login';
  useEffect(() => {
    if (!loggingIn) return;
    const t = setInterval(refresh, LOGIN_POLL_MS);
    return () => clearInterval(t);
  }, [loggingIn, refresh]);
  const connected = account?.connected ?? false;
  useEffect(() => {
    if (loggingIn && connected) setState(loginDone);
  }, [loggingIn, connected, setState]);

  useEffect(
    () =>
      buttons.subscribe((button, action) => {
        if (action !== 'press' || latest.current.blocked) return;
        run(menuButton(latest.current.state, latest.current.account, button));
      }),
    [run],
  );

  const tap = (t: MenuTap) => {
    if (!latest.current.blocked) run(menuTap(latest.current.state, latest.current.account, t));
  };

  return (
    <div
      className={blocked ? 'video-menu video-hidden' : 'video-menu'}
      role="region"
      aria-label="Vídeos"
      aria-hidden={blocked || undefined}
    >
      {screen.kind === 'menu' && (
        <>
          <h2 className="video-menu-title">Vídeos</h2>
          <Rows
            index={screen.index}
            rows={menuItems(account).map((item) => ({ key: item.id, title: item.label }))}
            onTap={(index) => tap({ kind: 'row', index })}
          />
          {account?.lost && !account.connected && (
            <p className="video-menu-note">O login do YouTube expirou: conecte de novo.</p>
          )}
          <p className="video-menu-hint">Setas: escolher · A: abrir · ▲: falar · B: voltar</p>
        </>
      )}
      {screen.kind === 'keyboard' && (
        <>
          <h2 className="video-menu-title">Buscar vídeo</h2>
          <KeyboardView
            state={state.keyboard}
            secret={false}
            label="Busca"
            onTap={(row, col) => tap({ kind: 'key', row, col })}
          />
          <p className="video-menu-hint">
            Setas: mover · A: tecla · ▲: apagar · OK: buscar · B: voltar
          </p>
        </>
      )}
      {screen.kind === 'loading' && (
        <>
          <h2 className="video-menu-title">
            {screen.request.kind === 'search' ? `Buscando ${screen.title}…` : screen.title}
          </h2>
          <p className="video-menu-error">Carregando…</p>
          <p className="video-menu-hint">B: voltar</p>
        </>
      )}
      {screen.kind === 'videos' && (
        <>
          <h2 className="video-menu-title">{screen.title}</h2>
          <Rows
            index={screen.index}
            rows={screen.items.map((v) => ({ key: v.id, title: v.title, detail: v.channel }))}
            onTap={(index) => tap({ kind: 'row', index })}
          />
          <p className="video-menu-hint">Setas: escolher · A: assistir · ▲: falar · B: voltar</p>
        </>
      )}
      {screen.kind === 'playlists' && (
        <>
          <h2 className="video-menu-title">Minhas playlists</h2>
          <Rows
            index={screen.index}
            rows={screen.items.map((p) => ({
              key: p.id,
              title: p.title,
              detail: p.count === 1 ? '1 vídeo' : `${p.count} vídeos`,
            }))}
            onTap={(index) => tap({ kind: 'row', index })}
          />
          <p className="video-menu-hint">Setas: escolher · A: abrir · ▲: falar · B: voltar</p>
        </>
      )}
      {screen.kind === 'channels' && (
        <>
          <h2 className="video-menu-title">Inscrições</h2>
          <Rows
            index={screen.index}
            rows={screen.items.map((c) => ({ key: c.id, title: c.title }))}
            onTap={(index) => tap({ kind: 'row', index })}
          />
          <p className="video-menu-hint">Setas: escolher · A: abrir · ▲: falar · B: voltar</p>
        </>
      )}
      {screen.kind === 'login' && <Login account={account} />}
      {screen.kind === 'disconnect' && (
        <>
          <h2 className="video-menu-title">Desconectar o YouTube?</h2>
          <p className="video-menu-error">
            O BMO esquece o login da sua conta. A busca continua funcionando.
          </p>
          <p className="video-menu-hint">A: desconectar · B: voltar</p>
        </>
      )}
      {screen.kind === 'error' && (
        <>
          <h2 className="video-menu-title">{screen.title}</h2>
          <p className="video-menu-error" role="alert">
            {menuError(screen.code)}
          </p>
          <p className="video-menu-hint">
            {screen.request ? 'A: tentar de novo · B: voltar' : 'A ou B: voltar'}
          </p>
        </>
      )}
    </div>
  );
}

/** A list that scrolls with the selection (a list may hold 50 rows; the screen shows 6). */
function Rows({
  rows,
  index,
  onTap,
}: {
  rows: { key: string; title: string; detail?: string }[];
  index: number;
  onTap: (index: number) => void;
}) {
  const selected = Math.max(0, Math.min(index, rows.length - 1));
  const [start, end] = visibleRows(rows.length, selected);
  return (
    <>
      <ul className="video-menu-list">
        {rows.slice(start, end).map((row, i) => (
          <li
            key={row.key}
            className={start + i === selected ? 'selected' : undefined}
            onClick={() => onTap(start + i)}
          >
            <span className="video-result-title">{row.title}</span>
            {row.detail && <span className="video-result-channel">{row.detail}</span>}
          </li>
        ))}
      </ul>
      {rows.length > end - start && (
        <p className="video-menu-count">
          {selected + 1}/{rows.length}
        </p>
      )}
    </>
  );
}

const LOGIN_ENDED: Partial<Record<AccountView['status'], string>> = {
  denied: 'O acesso não foi permitido.',
  expired: 'O código venceu antes do login.',
  failed: 'O Google não concluiu o login.',
};

/** The login, like a TV's: a code to type at google.com/device on her phone. */
function Login({ account }: { account: AccountView | null }) {
  const login = account?.status === 'waiting' ? account.login : null;
  const ended = account ? LOGIN_ENDED[account.status] : undefined;
  if (login) {
    const left = Math.round(login.seconds);
    return (
      <div className="video-login" role="dialog" aria-label="Conectar o YouTube">
        <div className="video-login-qr">
          <QrCode text={login.url} label="QR code da página de login do Google" />
        </div>
        <div className="video-login-text">
          <strong>Conecte o seu YouTube</strong>
          <span>
            No celular, abra <b>{login.url.replace(/^https?:\/\/(www\.)?/, '')}</b> (ou aponte a
            câmera para o código) e digite:
          </span>
          <span className="video-login-code">{login.code}</span>
          <span className="video-login-time">
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} · B: cancelar
          </span>
        </div>
      </div>
    );
  }
  return (
    <>
      <h2 className="video-menu-title">Conectar o YouTube</h2>
      <p className="video-menu-error" role={ended ? 'alert' : 'status'}>
        {ended ?? 'Pedindo um código ao Google…'}
      </p>
      <p className="video-menu-hint">{ended ? 'A: tentar de novo · B: voltar' : 'B: voltar'}</p>
    </>
  );
}
