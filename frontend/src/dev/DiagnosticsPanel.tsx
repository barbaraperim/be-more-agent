import { useCallback, useEffect, useState, type ReactNode } from 'react';

/**
 * Milestone 6 dashboard section: is this Raspberry Pi ready to be BMO? Read-only checks run by
 * the backend (`GET /api/device/diagnostics`, docs/raspberry-pi.md §6): board, power,
 * temperature, clock, GPIO, camera module, USB audio, kiosk, services.
 */

export type CheckStatus = 'ok' | 'warn' | 'fail' | 'info';

export interface DiagnosticCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  hint: string | null;
}

export interface DiagnosticsReport {
  status: 'ok' | 'warn' | 'fail';
  checks: DiagnosticCheck[];
}

export const STATUS_MARK: Record<CheckStatus, string> = {
  ok: '✔',
  warn: '!',
  fail: '✘',
  info: '·',
};

export const OVERALL_LABEL: Record<DiagnosticsReport['status'], string> = {
  ok: 'tudo certo',
  warn: 'com avisos',
  fail: 'com problemas',
};

export async function fetchDiagnostics(): Promise<DiagnosticsReport> {
  const res = await fetch('/api/device/diagnostics');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as DiagnosticsReport;
}

export function DiagnosticsPanel({
  Section,
}: {
  Section: (p: { title: string; open?: boolean; children: ReactNode }) => ReactNode;
}) {
  const [report, setReport] = useState<DiagnosticsReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      setReport(await fetchDiagnostics());
      setError(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <Section title="Aparelho (Raspberry Pi)" open={false}>
      <div className="row">
        <span className="muted">
          {report ? `Diagnóstico: ${OVERALL_LABEL[report.status]}` : 'Diagnóstico…'}
        </span>
        <button type="button" onClick={() => void refresh()} disabled={busy}>
          {busy ? 'Verificando…' : 'Verificar de novo'}
        </button>
      </div>
      {error && <pre className="dash-problem">{error}</pre>}
      {report && (
        <table className="dash-table diag-table">
          <tbody>
            {report.checks.map((c) => (
              <tr key={c.id} className={`diag-${c.status}`}>
                <td aria-label={c.status}>{STATUS_MARK[c.status]}</td>
                <th scope="row">{c.label}</th>
                <td>
                  {c.detail}
                  {c.hint && c.status !== 'ok' && <div className="muted">→ {c.hint}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}
