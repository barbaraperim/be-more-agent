import { useCallback, useEffect, useRef, useState } from 'react';
import { buttons } from '../../services/input';
import { QrCode } from './QrCode';
import {
  photoDate,
  photosApi,
  PhotoApiError,
  takeFailureLine,
  type Photo,
  type ShareLink,
  type ShareProblem,
} from './api';

import {
  ACTIONS,
  clampGallery,
  galleryButton,
  initialGallery,
  type GalleryEffect,
  type GalleryState,
} from './model';

/** BMO's words when a phone could not open the link: [what happened, what to do]. */
const SHARE_PROBLEMS: Record<ShareProblem, [string, string]> = {
  loopback_only: [
    'O celular ainda não consegue falar com o BMO.',
    'O BMO precisa aceitar a rede Wi-Fi (BMO_HOST=0.0.0.0, veja docs/photos.md).',
  ],
  no_network: [
    'BMO está fora da rede Wi-Fi.',
    'Conecte o BMO ao Wi-Fi nas configurações e tente de novo.',
  ],
  not_listening: [
    'BMO não conseguiu abrir a porta para o celular.',
    'Tente de novo daqui a pouco. Se continuar, reinicie o BMO.',
  ],
};
interface ShareState {
  /** What was asked for: one photo id, or `null` for the whole album. */
  target: string | null;
  link: ShareLink | null;
  failed: boolean;
}

const HINTS: Record<GalleryState['view'], string> = {
  grid: 'A: abrir · ▲: tirar foto · B: sair',
  photo: '◀ ▶: passar · A: opções · B: voltar',
  actions: 'Setas: escolher · A: ok · B: voltar',
  confirm: 'A: apagar · B: não',
  share: 'B: fechar',
};

/**
 * BMO's photo gallery over its face (app mode `photos`, docs/photos.md). Opened by "BMO,
 * mostra as fotos" or ▼ on the face; the screen owns the buttons while it is open (the
 * backend ignores them). Leaving sends `photos_closed`. Photos come from the backend's
 * album and never go anywhere else, except through a QR code link someone asked for.
 */
export function PhotoGallery({
  rev,
  busy,
  onLeave,
  say,
}: {
  /** `photosRev`: bumped by `photos_changed`, reloads the list. */
  rev: number;
  /** A capture is on screen: the camera overlay is in charge, buttons wait. */
  busy: boolean;
  onLeave: () => void;
  say: (line: string) => void;
}) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [max, setMax] = useState(0);
  const [state, setState] = useState<GalleryState>(initialGallery);
  const [share, setShare] = useState<ShareState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const taking = useRef(false);

  useEffect(() => {
    let alive = true;
    photosApi.list().then(
      (list) => {
        if (!alive) return;
        setPhotos(list.photos);
        setMax(list.max);
      },
      () => alive && setPhotos((p) => p ?? []),
    );
    return () => {
      alive = false;
    };
  }, [rev]);

  const count = photos?.length ?? 0;
  const view = clampGallery(state, count);

  const requestShare = useCallback((target: string | null) => {
    setShare({ target, link: null, failed: false });
    photosApi.share(target).then(
      (link) => setShare({ target, link, failed: false }),
      () => setShare({ target, link: null, failed: true }),
    );
  }, []);

  const closeShare = useCallback(() => {
    setShare(null);
    void photosApi.revokeShares().catch(() => undefined);
  }, []);

  const run = useCallback(
    (effect: GalleryEffect) => {
      const list = photos ?? [];
      switch (effect.type) {
        case 'leave':
          if (share) closeShare();
          onLeave();
          return;
        case 'take':
          if (taking.current) return;
          taking.current = true;
          photosApi
            .take()
            .then(() => setState((s) => ({ ...s, view: 'grid', cursor: 0 })))
            .catch((err: unknown) => {
              say(takeFailureLine(err instanceof PhotoApiError ? err.code : 'failed'));
            })
            .finally(() => {
              taking.current = false;
            });
          return;
        case 'delete': {
          const photo = list[effect.index];
          if (photo) {
            setPhotos(list.filter((p) => p.id !== photo.id)); // at once; the reload confirms
            void photosApi.remove(photo.id).catch(() => say('BMO não conseguiu apagar essa foto.'));
          }
          return;
        }
        case 'share':
          requestShare(effect.index === null ? null : (list[effect.index]?.id ?? null));
          return;
        case 'reshare':
          if (share && (share.failed || (share.link && share.link.expiresAt * 1000 <= now)))
            requestShare(share.target);
          return;
        case 'close_share':
          closeShare();
          return;
        case 'none':
          return;
      }
    },
    [photos, share, now, onLeave, say, requestShare, closeShare],
  );

  // Buttons: one handler at a time, latest state (no stale closures).
  const latest = useRef({ view, count, run, busy });
  latest.current = { view, count, run, busy };
  useEffect(
    () =>
      buttons.subscribe((button, action) => {
        const { view: v, count: n, run: r, busy: b } = latest.current;
        if (action !== 'press' || b) return;
        const next = galleryButton(v, button, n);
        setState(next.state);
        r(next.effect);
      }),
    [],
  );

  // The QR code's countdown.
  useEffect(() => {
    if (view.view !== 'share') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [view.view]);

  // Leaving the gallery any other way (a game opened, BMO asleep) closes open links too.
  const shareOpen = share !== null;
  useEffect(() => {
    if (!shareOpen) return;
    return () => void photosApi.revokeShares().catch(() => undefined);
  }, [shareOpen]);

  // Keep the selected thumbnail in view.
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (view.view !== 'grid') return;
    const cell = grid.current?.children[view.cursor] as HTMLElement | undefined;
    cell?.scrollIntoView?.({ block: 'nearest' });
  }, [view.view, view.cursor]);

  const current = photos?.[view.cursor];
  const tap = (patch: Partial<GalleryState>) => setState((s) => ({ ...s, ...patch }));

  return (
    <div className="gallery" role="dialog" aria-label="Fotos do BMO">
      <header className="gallery-header">
        <span>Fotos do BMO</span>
        {photos && (
          <span className="gallery-count">
            {count}/{max}
          </span>
        )}
      </header>

      {photos === null ? (
        <p className="gallery-empty">Carregando…</p>
      ) : count === 0 ? (
        <p className="gallery-empty">
          Ainda não tem nenhuma foto!
          <br />
          Aperte A para o BMO tirar uma.
        </p>
      ) : view.view === 'grid' ? (
        <div className="gallery-grid" ref={grid}>
          {photos.map((p, i) => (
            <button
              key={p.id}
              type="button"
              className={`gallery-cell${i === view.cursor ? ' selected' : ''}`}
              onClick={() => tap({ cursor: i, view: 'photo' })}
            >
              <img src={photosApi.thumbUrl(p.id)} alt={`Foto de ${photoDate(p)}`} loading="lazy" />
            </button>
          ))}
        </div>
      ) : (
        view.view !== 'share' &&
        current && (
          <figure className="gallery-photo" onClick={() => tap({ view: 'actions', action: 0 })}>
            <img src={photosApi.url(current.id)} alt={`Foto de ${photoDate(current)}`} />
            <figcaption>
              {photoDate(current)}
              <span className="gallery-pos">
                {view.cursor + 1}/{count}
              </span>
            </figcaption>
          </figure>
        )
      )}

      {view.view === 'actions' && (
        <ul className="gallery-menu" role="menu">
          {ACTIONS.map((a, i) => (
            <li key={a.id} role="menuitem" className={i === view.action ? 'selected' : ''}>
              {a.label}
            </li>
          ))}
        </ul>
      )}

      {view.view === 'confirm' && (
        <div className="gallery-menu gallery-confirm" role="alertdialog">
          Apagar essa foto?
        </div>
      )}

      {view.view === 'share' && share && <SharePanel share={share} now={now} />}

      <footer className="gallery-hint">{HINTS[view.view]}</footer>
    </div>
  );
}

function SharePanel({ share, now }: { share: ShareState; now: number }) {
  const { link } = share;
  if (share.failed) {
    return (
      <div className="gallery-share">
        <p>BMO não conseguiu preparar o link.</p>
        <p className="gallery-share-small">A: tentar de novo</p>
      </div>
    );
  }
  if (!link) {
    return (
      <div className="gallery-share">
        <p>Preparando…</p>
      </div>
    );
  }
  if (!link.reachable || !link.url) {
    // No QR code that would not open: BMO says why instead.
    return (
      <div className="gallery-share">
        <p>{SHARE_PROBLEMS[link.problem ?? 'loopback_only'][0]}</p>
        <p className="gallery-share-small">{SHARE_PROBLEMS[link.problem ?? 'loopback_only'][1]}</p>
      </div>
    );
  }
  const left = Math.max(0, Math.round(link.expiresAt - now / 1000));
  if (left === 0) {
    return (
      <div className="gallery-share">
        <p>Esse QR code expirou.</p>
        <p className="gallery-share-small">A: gerar outro</p>
      </div>
    );
  }
  const what = link.photos === 1 ? 'esta foto' : `as ${link.photos} fotos`;
  const url = link.url;
  return (
    <div className="gallery-share">
      <QrCode text={url} label={`QR code para baixar ${what} no celular`} />
      <div className="gallery-share-text">
        <p>Aponte a câmera do celular para baixar {what}.</p>
        <p className="gallery-share-small">
          Mesma rede Wi-Fi · vale por mais {Math.floor(left / 60)}:
          {String(left % 60).padStart(2, '0')}
        </p>
      </div>
    </div>
  );
}
