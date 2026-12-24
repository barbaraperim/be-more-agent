import { useEffect, useState } from 'react';
import { QrCode } from '../photos/QrCode';
import { buttons } from '../../services/input';
import { spotifyApi } from '../assistant/api';
import type { BmoState } from '../../state';

/**
 * Connect Spotify from a phone (docs/spotify.md §1b): a QR code with Spotify's login page.
 * B (or "Cancelar") closes it. After the login, a short "connected!" card.
 */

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
      <div className="pairing-qr">
        <QrCode text={pairing.url} label="QR code do login no Spotify" />
      </div>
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
