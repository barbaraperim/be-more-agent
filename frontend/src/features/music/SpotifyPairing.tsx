import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { buttons } from '../../services/input';
import { spotifyApi } from '../assistant/api';
import type { BmoState } from '../../state';

/**
 * Connect Spotify from a phone (docs/spotify.md §1b): a QR code with Spotify's login page.
 * B (or "Cancelar") closes it. After the login, a short "connected!" card.
 */

/** One SVG path for all dark modules (crisp at any size, no canvas). */
function qrPath(text: string): { d: string; size: number } {
  const qr = qrcode(0, 'L');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  }
  return { d, size: n };
}

function useSecondsLeft(until: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return Math.max(0, Math.round((until - now) / 1000));
}

export function SpotifyPairing({
  pairing,
  onDismiss,
}: {
  pairing: NonNullable<BmoState['pairing']>;
  onDismiss: () => void;
}) {
  const { d, size } = useMemo(() => qrPath(pairing.url), [pairing.url]);
  const left = useSecondsLeft(pairing.expiresAt);
  const waiting = pairing.status === 'waiting';

  useEffect(() => {
    if (waiting) {
      return buttons.subscribe((button, action) => {
        if (button === 'b' && action === 'press') void spotifyApi.cancelPairing().catch(() => {});
      });
    }
    const t = setTimeout(onDismiss, pairing.status === 'connected' ? 4000 : 6000);
    return () => clearTimeout(t);
  }, [waiting, pairing.status, onDismiss]);

  if (!waiting) {
    return (
      <div className="pairing" role="status">
        <div className="pairing-text pairing-done">
          {pairing.status === 'connected' ? (
            <>
              <strong>Spotify conectado! 🎶</strong>
              <span>Fala “BMO, toca…” e escolhe a música.</span>
            </>
          ) : (
            <>
              <strong>Não deu certo 😕</strong>
              <span>A conta precisa ser Premium e estar liberada no app do BMO.</span>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="pairing" role="dialog" aria-label="Conectar o Spotify">
      <svg
        className="pairing-qr"
        viewBox={`-2 -2 ${size + 4} ${size + 4}`}
        shapeRendering="crispEdges"
        aria-label="QR code do login no Spotify"
      >
        <rect x={-2} y={-2} width={size + 4} height={size + 4} fill="#fff" />
        <path d={d} fill="#000" />
      </svg>
      <div className="pairing-text">
        <strong>Conecta o seu Spotify</strong>
        <span>Aponta a câmera do celular para o código e entra na sua conta.</span>
        <span className="muted-on-screen">O celular precisa estar no mesmo Wi-Fi do BMO.</span>
        <span className="pairing-time">
          {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
        </span>
        <button type="button" onClick={() => void spotifyApi.cancelPairing().catch(() => {})}>
          Cancelar (B)
        </button>
      </div>
    </div>
  );
}
