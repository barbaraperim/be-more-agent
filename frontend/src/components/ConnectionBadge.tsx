import type { ConnectionStatus } from '../services/socket';

const LABELS: Record<ConnectionStatus, string> = {
  connecting: 'connecting…',
  open: 'online',
  closed: 'offline — retrying',
};

/** Small corner indicator. BMO keeps working offline; this just says so. */
export function ConnectionBadge({ status }: { status: ConnectionStatus }) {
  return (
    <div className={`badge badge-${status}`} role="status" title={LABELS[status]}>
      <span className="badge-dot" />
      {status !== 'open' && <span>{LABELS[status]}</span>}
    </div>
  );
}
