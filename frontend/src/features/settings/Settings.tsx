import { useCallback, useEffect, useRef, useState } from 'react';
import { buttons } from '../../services/input';
import { keyLabel, keysFor, shownText } from './keyboard';
import {
  ACTION_LABELS,
  MENU,
  networkActions,
  settingsButton,
  wifiRows,
  type Effect,
  type View,
  type WifiData,
} from './model';
import {
  bars,
  failureLine,
  networkApi,
  PHASE_LINES,
  staleStatus,
  type NetworkStatus,
  type WifiNetwork,
} from './network';
import {
  CONFIRM_TEXT,
  POWER_ITEMS,
  powerApi,
  powerButton,
  powerExpired,
  EXPIRED_TEXT,
  type PowerAction,
  type PowerView,
} from './power';
import './settings.css';

/**
 * BMO's settings (docs/network.md, docs/power.md), all by the physical buttons: Wi-Fi
 * (status, networks, hidden network, disconnect, forget, the on-screen keyboard) and power
 * (restart, turn off). A typed password lives only in this component's state, goes in one
 * request to the backend and is dropped.
 */
export function Settings({
  onLeave,
  powerConfirm,
}: {
  onLeave: () => void;
  powerConfirm: { action: PowerAction; id: number } | null;
}) {
  const [view, setView] = useState<View>({ screen: 'menu', index: 0 });
  const [power, setPower] = useState<PowerView>({ step: 'list', index: 0 });
  const [status, setStatus] = useState<NetworkStatus | null>(null);
  const [networks, setNetworks] = useState<WifiNetwork[]>([]);
  const [busy, setBusy] = useState<'scanning' | 'connecting' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const alive = useRef(true);
  const viewRef = useRef(view);
  const powerRef = useRef(power);
  const dataRef = useRef<WifiData>({ status, networks, busy: busy !== null });
  viewRef.current = view;
  powerRef.current = power;
  dataRef.current = { status, networks, busy: busy !== null };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const next = await networkApi.status();
      if (alive.current) setStatus(next);
    } catch {
      if (alive.current) setStatus(staleStatus);
    }
  }, []);

  const scan = useCallback(async () => {
    setBusy('scanning');
    setNotice(PHASE_LINES.scanning);
    try {
      const out = await networkApi.scan();
      if (!alive.current) return;
      if (!out.busy) setNetworks(out.networks);
      setNotice(out.error ? failureLine(out.error) : null);
    } catch {
      if (alive.current) setNotice(failureLine('manager_unavailable'));
    } finally {
      if (alive.current) setBusy(null);
      void refreshStatus();
    }
  }, [refreshStatus]);

  // The Wi-Fi status, every few seconds while the settings are open.
  useEffect(() => {
    void refreshStatus();
    const t = setInterval(() => void refreshStatus(), 5000);
    return () => clearInterval(t);
  }, [refreshStatus]);

  const expiryTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(expiryTimer.current), []);

  const requestPower = useCallback(async (action: PowerAction) => {
    try {
      const { token, expiresInS } = await powerApi.request(action);
      if (!alive.current) return;
      setPower((p) =>
        p.step === 'asking' && p.action === action
          ? { step: 'confirm', action, token, yes: false }
          : p,
      );
      // No renewal: when the token runs out, the dialog says so and asks again.
      clearTimeout(expiryTimer.current);
      expiryTimer.current = setTimeout(
        () => alive.current && setPower((p) => powerExpired(p, token)),
        Math.max(1, expiresInS - 1) * 1000,
      );
    } catch {
      if (alive.current) {
        setNotice('BMO não conseguiu preparar isso agora.');
        setPower({ step: 'list', index: 0 });
      }
    }
  }, []);

  // Voice asked to turn BMO off: show the confirmation (the safe answer selected).
  const confirmId = powerConfirm?.id;
  const confirmAction = powerConfirm?.action;
  useEffect(() => {
    if (confirmId === undefined || !confirmAction) return;
    setView({ screen: 'power' });
    setPower({ step: 'asking', action: confirmAction });
    void requestPower(confirmAction);
  }, [confirmId, confirmAction, requestPower]);

  const run = useCallback(
    (effect: Effect) => {
      switch (effect.kind) {
        case 'leave':
          onLeave();
          return;
        case 'scan':
          void scan();
          return;
        case 'connect': {
          const { ssid, password, hidden } = effect;
          setBusy('connecting');
          setNotice(PHASE_LINES.connecting);
          void networkApi
            .connect(ssid, password, hidden)
            .then((out) => {
              if (!alive.current) return;
              if (out.ok) {
                setStatus(out);
                setNotice(`BMO entrou na rede ${ssid}!`);
                return;
              }
              setNotice(failureLine(out.error));
              if (out.error === 'auth_failed' && password !== null) {
                // Try again: back to the keyboard, empty (the wrong password is gone).
                setView({
                  screen: 'keyboard',
                  purpose: hidden ? 'hidden_password' : 'password',
                  ssid,
                  keyboard: { text: '', layer: 'lower', row: 1, col: 0, reveal: false },
                });
              }
            })
            .catch(() => alive.current && setNotice(failureLine('failed')))
            .finally(() => {
              if (!alive.current) return;
              setBusy(null);
              void scan();
            });
          return;
        }
        case 'disconnect':
        case 'forget': {
          setBusy('connecting');
          const call =
            effect.kind === 'disconnect' ? networkApi.disconnect() : networkApi.forget(effect.ssid);
          void call
            .then((out) => {
              if (!alive.current) return;
              if (out.ok) setStatus(out);
              setNotice(
                out.ok
                  ? effect.kind === 'disconnect'
                    ? 'BMO saiu da rede.'
                    : 'BMO esqueceu essa rede.'
                  : failureLine(out.error),
              );
            })
            .catch(() => alive.current && setNotice(failureLine('failed')))
            .finally(() => {
              if (!alive.current) return;
              setBusy(null);
              void scan();
            });
          return;
        }
      }
    },
    [onLeave, scan],
  );

  useEffect(
    () =>
      buttons.subscribe((button, action) => {
        if (action !== 'press') return;
        const current = viewRef.current;
        if (current.screen === 'power') {
          const step = powerButton(powerRef.current, button);
          setPower(step.view);
          const effect = step.effect;
          if (!effect) return;
          if (effect.kind === 'back') {
            setView({ screen: 'menu', index: 1 });
            setPower({ step: 'list', index: 0 });
          } else if (effect.kind === 'request') {
            void requestPower(effect.action);
          } else if (effect.kind === 'cancel') {
            void powerApi.cancel().catch(() => undefined);
          } else {
            void powerApi
              .confirm(effect.token)
              .then((out) => {
                if (!alive.current || out.ok) return;
                if (out.error === 'expired') {
                  setPower((p) => powerExpired(p, effect.token));
                } else {
                  setNotice('BMO não conseguiu. Ele continua acordado.');
                  setPower({ step: 'list', index: 0 });
                }
              })
              .catch(() => alive.current && setPower({ step: 'list', index: 0 }));
          }
          return;
        }
        const step = settingsButton(current, button, dataRef.current);
        setView(step.view);
        if (step.view.screen !== current.screen) setNotice(null);
        if (step.effect) run(step.effect);
      }),
    [requestPower, run],
  );

  return (
    <div className="settings" role="region" aria-label="Configurações">
      {view.screen === 'menu' && <Menu index={view.index} status={status} />}
      {view.screen === 'wifi' && (
        <WifiScreen index={view.index} data={{ status, networks, busy: busy !== null }} />
      )}
      {view.screen === 'network' && (
        <NetworkScreen
          network={networks.find((n) => n.ssid === view.ssid)}
          ssid={view.ssid}
          index={view.index}
        />
      )}
      {view.screen === 'keyboard' && <KeyboardScreen view={view} />}
      {view.screen === 'power' && <PowerScreen view={power} />}
      {notice && (
        <p className="settings-notice" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}

function Menu({ index, status }: { index: number; status: NetworkStatus | null }) {
  return (
    <>
      <h2 className="settings-title">Configurações</h2>
      <ul className="settings-list">
        {MENU.map((item, i) => (
          <li key={item.id} className={i === index ? 'selected' : undefined}>
            {item.label}
            {item.id === 'wifi' && (
              <span className="settings-aside">{status?.ssid ?? 'sem rede'}</span>
            )}
          </li>
        ))}
      </ul>
      <p className="settings-hint">▲ ▼: escolher · A: abrir · B: voltar</p>
    </>
  );
}

function WifiStatus({ status }: { status: NetworkStatus | null }) {
  if (!status) return <p className="settings-status">BMO não conseguiu ver o Wi-Fi.</p>;
  return (
    <p className="settings-status">
      {status.connected && status.ssid ? (
        <>
          <strong>{status.ssid}</strong> {bars(status.signal)} ·{' '}
        </>
      ) : null}
      {PHASE_LINES[status.phase]}
      {status.stale && <span className="settings-aside"> (BMO está olhando de novo…)</span>}
      {status.simulated && <span className="settings-aside"> (simulado)</span>}
    </p>
  );
}

function WifiScreen({ index, data }: { index: number; data: WifiData }) {
  const rows = wifiRows(data);
  return (
    <>
      <h2 className="settings-title">Wi-Fi</h2>
      <WifiStatus status={data.status} />
      <ul className="settings-list settings-scroll">
        {rows.map((row, i) => {
          const selected = i === Math.min(index, rows.length - 1) ? 'selected' : undefined;
          if (row.kind === 'refresh')
            return (
              <li key="refresh" className={selected}>
                ↻ Procurar redes de novo
              </li>
            );
          if (row.kind === 'hidden')
            return (
              <li key="hidden" className={selected}>
                + Rede oculta
              </li>
            );
          const n = row.network;
          return (
            <li key={n.ssid} className={selected} ref={selected ? scrollIntoView : undefined}>
              <span className="settings-ssid">
                {n.active ? '✓ ' : ''}
                {n.ssid}
              </span>
              <span className="settings-aside">
                {n.secure ? '🔒 ' : ''}
                {bars(n.signal)}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="settings-hint">▲ ▼: escolher · A: abrir · B: voltar</p>
    </>
  );
}

function scrollIntoView(el: HTMLElement | null) {
  el?.scrollIntoView?.({ block: 'nearest' });
}

function NetworkScreen({
  network,
  ssid,
  index,
}: {
  network: WifiNetwork | undefined;
  ssid: string;
  index: number;
}) {
  const actions = networkActions(network);
  return (
    <>
      <h2 className="settings-title">{ssid}</h2>
      <p className="settings-status">
        {network
          ? `${network.active ? 'Conectado' : network.saved ? 'Rede salva' : 'Rede nova'} · ${
              network.secure ? 'com senha' : 'aberta'
            } · sinal ${bars(network.signal)}`
          : 'BMO não vê mais essa rede.'}
      </p>
      <ul className="settings-list">
        {actions.map((a, i) => (
          <li
            key={a}
            className={i === Math.min(index, actions.length - 1) ? 'selected' : undefined}
          >
            {ACTION_LABELS[a]}
          </li>
        ))}
      </ul>
      <p className="settings-hint">▲ ▼: escolher · A: confirmar · B: voltar</p>
    </>
  );
}

function KeyboardScreen({ view }: { view: Extract<View, { screen: 'keyboard' }> }) {
  const secret = view.purpose !== 'hidden_ssid';
  const kb = view.keyboard;
  const rows = keysFor(kb.layer, secret);
  // The selected key, clamped like `currentKey` does.
  const selRow = Math.min(kb.row, rows.length - 1);
  const selCol = Math.min(kb.col, (rows[selRow]?.length ?? 1) - 1);
  const title =
    view.purpose === 'hidden_ssid'
      ? 'Nome da rede oculta'
      : view.purpose === 'hidden_password'
        ? `Senha de ${view.ssid} (vazio: rede aberta)`
        : `Senha de ${view.ssid}`;
  return (
    <>
      <h2 className="settings-title">{title}</h2>
      <div className="kb-field" aria-label={secret ? 'Senha' : 'Texto'}>
        {shownText(kb, secret)}
        <span className="kb-caret" />
      </div>
      <div className="kb" role="group" aria-label="Teclado">
        {rows.map((row, r) => (
          <div key={r} className="kb-row">
            {row.map((key, c) => (
              <span
                key={c}
                className={`kb-key kb-${key.kind}${r === selRow && c === selCol ? ' selected' : ''}`}
              >
                {keyLabel(key, kb.reveal)}
              </span>
            ))}
          </div>
        ))}
      </div>
      <p className="settings-hint">✚: mover · A: tecla · △: apagar · B: cancelar</p>
    </>
  );
}

function PowerScreen({ view }: { view: PowerView }) {
  if (view.step === 'list') {
    return (
      <>
        <h2 className="settings-title">Energia</h2>
        <ul className="settings-list">
          {POWER_ITEMS.map((item, i) => (
            <li key={item.id} className={i === view.index ? 'selected' : undefined}>
              {item.label}
            </li>
          ))}
        </ul>
        <p className="settings-hint">▲ ▼: escolher · A: confirmar · B: voltar</p>
      </>
    );
  }
  const text =
    view.step === 'expired' ? { ...EXPIRED_TEXT, detail: null } : CONFIRM_TEXT[view.action];
  const answering = view.step === 'confirm' || view.step === 'expired';
  return (
    <div className="power-confirm" role="alertdialog" aria-label={text.question}>
      <p className="power-question">{text.question}</p>
      {text.detail && <p className="power-detail">{text.detail}</p>}
      <div className="power-choices">
        <span className={answering && !view.yes ? 'selected' : undefined}>{text.no}</span>
        <span className={answering && view.yes ? 'selected' : undefined}>{text.yes}</span>
      </div>
      <p className="settings-hint">◀ ▶: escolher · A: confirmar · B: voltar</p>
    </div>
  );
}
