import { useCallback, useEffect, useState } from 'react';
import type { SaveData } from '../features/games/state/save';
import type { GameSession } from '../features/games/state/session';

/**
 * Development-only save inspector (inside the DevPanel; never in production builds).
 * Shows the adventure save, never media or device data (the save holds ids only).
 */
const DOMAINS = [
  'player',
  'position',
  'checkpoint',
  'exploration',
  'memories',
  'quests',
  'inventory',
  'restaurant',
  'cooking',
  'library',
  'dungeon',
  'worldObjects',
  'npcs',
  'minigames',
  'narrative',
  'affectionNetwork',
  'companions',
  'catedex',
] as const satisfies readonly (keyof SaveData)[];
type Domain = (typeof DOMAINS)[number];

export function SaveDevTools() {
  const [session, setSession] = useState<GameSession | null>(null);
  const [domain, setDomain] = useState<Domain | 'all'>('all');
  const [message, setMessage] = useState('');
  const [, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let off: (() => void) | undefined;
    void import('../features/games/state/session').then(async ({ GameSession }) => {
      const s = await GameSession.boot();
      setSession(s);
      off = s.store.subscribe(refresh);
    });
    return () => off?.();
  }, [refresh]);

  if (!session) return <p>Carregando save…</p>;
  const data = session.store.data;
  const shown = domain === 'all' ? data : data[domain];
  const repo = session.repo as { failWrites?: boolean };

  const run = async (label: string, action: () => Promise<boolean | undefined>) => {
    try {
      const result = await action();
      setMessage(`${label}: ${result === false ? 'falhou' : 'ok'}`);
    } catch (err) {
      setMessage(`${label}: ${String(err)}`);
    }
    refresh();
  };

  const exportSave = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `be-more-affection-save-r${data.meta.revision}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importSave = (file: File) =>
    run('Importar', async () => {
      const { validateSave } = await import('../features/games/state/validator');
      const result = validateSave(await file.text());
      if (!result.ok) throw new Error(`save inválido (${result.reason}: ${result.detail})`);
      if (!window.confirm('Substituir a aventura atual pelo arquivo? (um backup é criado antes)'))
        return;
      return session.importSave(result.save);
    });

  const resetDomain = (d: Domain) =>
    run(`Resetar ${d}`, async () => {
      if (!window.confirm(`Resetar "${d}"? O resto do progresso fica.`)) return;
      const { emptySave } = await import('../features/games/state/save');
      const fresh = emptySave();
      session.store.update(
        (draft) => {
          (draft as unknown as Record<string, unknown>)[d] = fresh[d];
        },
        { priority: 'important', reason: `dev_reset_${d}` },
      );
      return true;
    });

  return (
    <div className="dev-save">
      <strong>
        Save ({session.storageKind}, {session.status})
      </strong>
      <div>
        rev {data.meta.revision} · salvo rev {session.scheduler.persistedRevision} ·{' '}
        {session.scheduler.dirty ? 'alterações pendentes' : 'em dia'} · {session.scheduler.writes}{' '}
        gravações
      </div>
      <div>
        <button
          onClick={() => void run('Autosave', () => session.scheduler.flush('dev', {}, true))}
        >
          forçar autosave
        </button>
        <button
          onClick={() => {
            repo.failWrites = !repo.failWrites;
            setMessage(`Falha simulada: ${repo.failWrites ? 'ligada' : 'desligada'}`);
          }}
        >
          {repo.failWrites ? 'parar falha' : 'simular falha'}
        </button>
        <button
          onClick={() =>
            void run('Recarregar', async () => {
              const { GameSession } = await import('../features/games/state/session');
              await session.scheduler.flush('dev_reload');
              GameSession.reset();
              setSession(await GameSession.boot());
              setMessage('Recarregado. Reabra o jogo para aplicar.');
              return true;
            })
          }
        >
          recarregar save
        </button>
        <button onClick={exportSave}>exportar</button>
        <label className="dev-file">
          importar
          <input
            type="file"
            accept="application/json"
            onChange={(e) => e.target.files?.[0] && importSave(e.target.files[0])}
          />
        </label>
        <button
          onClick={() =>
            void run('Resetar tudo', async () => {
              if (!window.confirm('Apagar TODO o progresso? (um backup é criado antes)')) return;
              return session.newGame();
            })
          }
        >
          resetar tudo
        </button>
      </div>
      <div>
        <select value={domain} onChange={(e) => setDomain(e.target.value as Domain | 'all')}>
          <option value="all">tudo</option>
          {DOMAINS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        {domain !== 'all' && (
          <button onClick={() => void resetDomain(domain)}>resetar {domain}</button>
        )}
      </div>
      {message && <div>{message}</div>}
      <pre className="dev-json">{JSON.stringify(shown, null, 2)}</pre>
    </div>
  );
}
