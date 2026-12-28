import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { assistantApi, spotifyApi, type SpotifyStatus } from '../features/assistant/api';

/** Music (docs/spotify.md): connect Spotify once, then ask BMO by voice or text. */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="dash-section" open>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

const TRIES = ['BMO, toca Os Mutantes', 'que música é essa?', 'pausa a música', 'próxima música'];

export function MusicPanel() {
  const [status, setStatus] = useState<SpotifyStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await spotifyApi.status());
    } catch (err) {
      setProblem(String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
    // The login finishes in another tab: notice it when this one regains focus.
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  const pair = async () => {
    try {
      await spotifyApi.startPairing();
      setProblem(null);
    } catch (err) {
      setProblem(String(err));
    }
  };

  const disconnect = async () => {
    try {
      await spotifyApi.disconnect();
    } catch (err) {
      setProblem(String(err));
    }
    void refresh();
  };

  return (
    <Section title="Música (Spotify)">
      {problem && <div className="dash-error">{problem}</div>}
      {status && !status.configured && (
        <div className="muted">
          Defina <code>SPOTIFY_CLIENT_ID</code> no <code>.env</code> e registre{' '}
          <code>{status.redirectUri}</code> no app do Spotify (docs/spotify.md).
        </div>
      )}
      {status?.configured && !status.connected && (
        <div>
          <button type="button" onClick={() => window.open(spotifyApi.loginUrl, '_blank')}>
            Conectar Spotify
          </button>{' '}
          {status.pairing && (
            <button type="button" onClick={() => void pair()}>
              Conectar pelo celular (QR)
            </button>
          )}
          <div className="muted">
            Abra neste mesmo computador: o Spotify volta para <code>{status.redirectUri}</code>.
          </div>
        </div>
      )}
      {status?.connected && (
        <div>
          <div>
            Conectado. Toca em <strong>{status.deviceName}</strong> se estiver ligado; senão no
            aparelho do Spotify que estiver tocando.{' '}
            <button type="button" onClick={() => void disconnect()}>
              Desconectar
            </button>{' '}
            {status.pairing && (
              <button type="button" onClick={() => void pair()}>
                Trocar de conta (QR)
              </button>
            )}
          </div>
          {!status.canStream && (
            <div className="dash-error">
              Este login é de antes do player na tela: conecte de novo para o Spotify tocar no
              próprio BMO (ele ainda controla outros aparelhos).
            </div>
          )}
          <div className="row">
            {TRIES.map((t) => (
              <button key={t} type="button" onClick={() => void assistantApi.send(t)}>
                {t}
              </button>
            ))}
          </div>
        </div>
      )}
    </Section>
  );
}
