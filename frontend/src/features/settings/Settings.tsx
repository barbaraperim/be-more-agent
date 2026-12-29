import { useCallback, useEffect, useRef, useState } from 'react';
import { buttons } from '../../services/input';
import {
  DATA_ITEMS,
  DATA_TEXT,
  dataApi,
  dataButton,
  dataError,
  dataExpired,
  createdText,
  formatBytes,
  formatDate,
  markRestored,
  resumedResult,
  resumeView,
  type DataEffect,
  type DataView,
  type Storage,
} from './data';
import { KeyboardView } from './KeyboardView';
import {
  ACTION_LABELS,
  MENU,
  menuAt,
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
import {
  REST_ITEMS,
  REST_TEXT,
  restApi,
  restButton,
  restOptionLabel,
  type RestStatus,
} from './rest';
import {
  VOLUME_TEXT,
  volumeApi,
  volumeBar,
  volumeButton,
  volumeLabel,
  type VolumeStatus,
} from './volume';
import { voiceSettings, useVoiceSettings } from '../voice/settings';
import { useVoiceStatus } from '../voice/useVoice';
import { wakeChime } from '../voice/wakeword/chime';
import { HEY_ITEMS, HEY_TEXT, heyButton, SENSITIVITY, sensitivityIndex } from './heyBmo';
import {
  installing,
  statusLine,
  UPDATE_TEXT,
  updateApi,
  updateButton,
  updateItems,
  versionLabel,
  type UpdateEffect,
  type UpdateStatus,
} from './update';
import './settings.css';

/**
 * BMO's settings (docs/network.md, docs/backup.md, docs/power.md), all by the physical
 * buttons: Wi-Fi (status, networks, hidden network, disconnect, forget, the on-screen
 * keyboard), Volume (the speaker), Hey BMO (the wake word), "Meus dados" (backup, restore,
 * storage), Descanso (rest now, rest by himself), Atualizar BMO (a new version from GitHub;
 * BMO opens it himself to offer one) and power (restart, turn off). A typed password lives
 * only in this component's state, goes in one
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
  const [dataView, setDataView] = useState<DataView>({ step: 'list', index: 0 });
  const [storage, setStorage] = useState<Storage | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [rest, setRest] = useState<RestStatus | null>(null);
  const [volume, setVolume] = useState<VolumeStatus | null>(null);
  const [volumeFailed, setVolumeFailed] = useState(false);
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const restRef = useRef(rest);
  restRef.current = rest;
  const [status, setStatus] = useState<NetworkStatus | null>(null);
  const [networks, setNetworks] = useState<WifiNetwork[]>([]);
  const [busy, setBusy] = useState<'scanning' | 'connecting' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [update, setUpdate] = useState<UpdateStatus | null>(null);
  const updateRef = useRef(update);
  updateRef.current = update;
  const alive = useRef(true);
  const viewRef = useRef(view);
  const powerRef = useRef(power);
  const dataViewRef = useRef(dataView);
  const storageRef = useRef(storage);
  dataViewRef.current = dataView;
  storageRef.current = storage;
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

  const loadStorage = useCallback(async () => {
    try {
      const next = await dataApi.storage();
      if (alive.current) setStorage(next);
    } catch {
      if (alive.current) setNotice('BMO não conseguiu olhar o armazenamento agora.');
    }
  }, []);

  // This browser saw a restore end: forget the game's copies, remember which restore it was.
  const rememberRestore = useCallback((restoreId: string | null | undefined) => {
    try {
      markRestored(window.localStorage, restoreId);
    } catch {
      // no storage: nothing to forget
    }
  }, []);

  // "Meus dados" opens while a backup or restore still runs (the screen reloaded mid-way):
  // show it working again.
  const dataOpen = view.screen === 'data';
  useEffect(() => {
    if (!dataOpen) return;
    void dataApi
      .status()
      .then((s) => alive.current && setDataView((v) => resumeView(v, s)))
      .catch(() => undefined);
  }, [dataOpen]);

  // While a backup or restore runs, its progress (the backend does the work); one found
  // running when the screen came back shows its result when it ends.
  const working = dataView.step === 'working';
  useEffect(() => {
    if (!working) {
      setProgress(null);
      return;
    }
    const t = setInterval(() => {
      void dataApi
        .status()
        .then((s) => {
          if (!alive.current) return;
          setProgress(s.phase === 'idle' ? null : s.progress);
          const current = dataViewRef.current;
          const next = resumedResult(current, s);
          if (next === current) return;
          if (next.step === 'result' && next.reload) rememberRestore(s.restoreId);
          setDataView(next);
        })
        .catch(() => undefined);
    }, 500);
    return () => clearInterval(t);
  }, [working, rememberRestore]);

  // The speaker's volume: shown beside "Volume" in the menu, read again when its screen opens.
  const volumeOpen = view.screen === 'volume';
  useEffect(() => {
    void volumeApi
      .status()
      .then((v) => {
        if (!alive.current) return;
        setVolume(v);
        setVolumeFailed(false);
      })
      .catch(() => alive.current && setVolumeFailed(true));
  }, [volumeOpen]);

  // The rest settings, when their screen opens.
  const restOpen = view.screen === 'rest';
  useEffect(() => {
    if (!restOpen) return;
    void restApi
      .status()
      .then((r) => alive.current && setRest(r))
      .catch(() => alive.current && setNotice('BMO não conseguiu ver isso agora.'));
  }, [restOpen]);

  // A new version: BMO opened the settings himself to offer it (docs/updates.md). Also what
  // the menu shows beside "Atualizar BMO".
  useEffect(() => {
    void updateApi
      .status()
      .then((u) => {
        if (!alive.current) return;
        setUpdate(u);
        if (u.offer) setView({ screen: 'update', index: 0, auto: true });
      })
      .catch(() => undefined);
  }, []);

  // While it installs: the progress, until BMO restarts (the screen reloads by itself).
  const updating = installing(update);
  useEffect(() => {
    if (!updating) return;
    const t = setInterval(() => {
      void updateApi
        .status()
        .then((u) => {
          if (!alive.current) return;
          setUpdate(u);
          // It stopped before BMO restarted (no internet, local changes): say so here.
          if (u.upgrade?.phase === 'failed') setNotice(UPDATE_TEXT.failed);
        })
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(t);
  }, [updating]);

  const runUpdate = useCallback(
    (effect: UpdateEffect, auto: boolean) => {
      const leave = () => (auto ? onLeave() : setView(menuAt('update')));
      switch (effect.kind) {
        case 'back':
          leave();
          return;
        case 'later':
          void updateApi
            .dismiss()
            .then((u) => alive.current && setUpdate(u))
            .catch(() => undefined);
          leave();
          return;
        case 'check':
          setUpdate((u) => (u ? { ...u, state: 'checking' } : u));
          void updateApi
            .check()
            .then((u) => alive.current && setUpdate(u))
            .catch(() => alive.current && setNotice(UPDATE_TEXT.error));
          return;
        case 'start':
          void updateApi
            .start(effect.commit)
            .then((out) => {
              if (!alive.current) return;
              if (!out.ok)
                setNotice(
                  out.error === 'not_allowed' ? UPDATE_TEXT.notAllowed : UPDATE_TEXT.failedToStart,
                );
              return updateApi.status().then((u) => alive.current && setUpdate(u));
            })
            .catch(() => alive.current && setNotice(UPDATE_TEXT.failedToStart));
          return;
      }
    },
    [onLeave],
  );

  const dataExpiry = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(dataExpiry.current), []);

  const runData = useCallback(
    (effect: DataEffect) => {
      const fail = (error?: string, reason?: string) =>
        alive.current && setDataView({ step: 'result', text: dataError(error, reason) });
      switch (effect.kind) {
        case 'back':
          setView(menuAt('data'));
          setDataView({ step: 'list', index: 0 });
          return;
        case 'load':
          void loadStorage();
          return;
        case 'create':
          void dataApi
            .create(effect.destination)
            .then((out) => {
              if (!out.ok) return fail(out.error);
              if (!alive.current) return;
              setDataView({ step: 'result', text: createdText(out.sizeBytes) });
              void loadStorage();
            })
            .catch(() => fail());
          return;
        case 'prepare':
          void dataApi
            .prepare(effect.backup)
            .then((out) => {
              if (!out.ok) return fail(out.error);
              if (!alive.current) return;
              const token = out.token;
              setDataView({
                step: 'confirm',
                backup: effect.backup,
                token,
                contents: out.backup,
                yes: false,
              });
              clearTimeout(dataExpiry.current);
              dataExpiry.current = setTimeout(
                () => alive.current && setDataView((v) => dataExpired(v, token)),
                Math.max(1, out.expiresInS - 1) * 1000,
              );
            })
            .catch(() => fail());
          return;
        case 'cancel':
          clearTimeout(dataExpiry.current);
          void dataApi.cancel().catch(() => undefined);
          return;
        case 'confirm':
          clearTimeout(dataExpiry.current);
          void dataApi
            .confirm(effect.token)
            .then((out) => {
              if (!out.ok) return fail(out.error, out.reason);
              if (!alive.current) return;
              rememberRestore(out.restoreId);
              setDataView({ step: 'result', text: DATA_TEXT.restored, reload: true });
            })
            .catch(() => fail('restore_failed'));
          return;
        case 'reload':
          window.location.reload();
          return;
      }
    },
    [loadStorage, rememberRestore],
  );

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
            setView(menuAt('power'));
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
        if (current.screen === 'volume') {
          const effect = volumeButton(button, volumeRef.current);
          if (!effect) return;
          if (effect.kind === 'back') setView(menuAt('volume'));
          else if (effect.kind === 'test') void wakeChime(0.6);
          else {
            // shown at once (the buttons feel instant); the backend's answer is the truth
            const before = volumeRef.current;
            if (before)
              setVolume({ ...before, percent: effect.percent, muted: effect.percent === 0 });
            void volumeApi
              .set(effect.percent)
              .then((out) => {
                if (!alive.current) return;
                setVolume(out);
                // a little "bi-bip" at the new volume, so the person hears where it is
                if (out.percent > 0) void wakeChime(0.6);
              })
              .catch(() => {
                if (!alive.current) return;
                setVolume(before);
                setNotice('BMO não conseguiu mudar o volume.');
              });
          }
          return;
        }
        if (current.screen === 'hey') {
          const step = heyButton(current.index, button, voiceSettings.get());
          setView({ screen: 'hey', index: step.index });
          if (step.effect?.kind === 'back') setView(menuAt('hey'));
          else if (step.effect) voiceSettings.set(step.effect.patch);
          return;
        }
        if (current.screen === 'rest') {
          const step = restButton(current.index, button, restRef.current?.afterMin ?? 10);
          setView({ screen: 'rest', index: step.index });
          const effect = step.effect;
          if (!effect) return;
          if (effect.kind === 'back') setView(menuAt('rest'));
          else if (effect.kind === 'start')
            // The backend closes the settings and BMO rests (back to the face on waking).
            void restApi.start().catch(() => alive.current && setNotice('BMO não conseguiu.'));
          else
            void restApi
              .set(effect.afterMin)
              .then((out) => {
                if (alive.current && restRef.current)
                  setRest({ ...restRef.current, afterMin: out.afterMin });
              })
              .catch(() => alive.current && setNotice('BMO não conseguiu guardar isso.'));
          return;
        }
        if (current.screen === 'update') {
          const step = updateButton(current.index, button, updateRef.current);
          setView({ ...current, index: step.index });
          if (step.effect) {
            setNotice(null);
            runUpdate(step.effect, current.auto);
          }
          return;
        }
        if (current.screen === 'data') {
          const step = dataButton(dataViewRef.current, button, storageRef.current);
          setDataView(step.view);
          if (step.view.step !== dataViewRef.current.step) setNotice(null);
          if (step.effect) runData(step.effect);
          return;
        }
        const step = settingsButton(current, button, dataRef.current);
        setView(step.view);
        if (step.view.screen !== current.screen) setNotice(null);
        if (step.effect) run(step.effect);
      }),
    [requestPower, run, runData, runUpdate],
  );

  return (
    <div className="settings" role="region" aria-label="Configurações">
      {view.screen === 'menu' && (
        <Menu index={view.index} status={status} volume={volume} update={update} />
      )}
      {view.screen === 'update' && <UpdateScreen index={view.index} status={update} />}
      {view.screen === 'volume' && <VolumeScreen status={volume} failed={volumeFailed} />}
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
      {view.screen === 'rest' && <RestScreen index={view.index} status={rest} />}
      {view.screen === 'hey' && <HeyScreen index={view.index} />}
      {view.screen === 'data' && (
        <DataScreen view={dataView} storage={storage} progress={progress} />
      )}
      {notice && (
        <p className="settings-notice" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}

function Menu({
  index,
  status,
  volume,
  update,
}: {
  index: number;
  status: NetworkStatus | null;
  volume: VolumeStatus | null;
  update: UpdateStatus | null;
}) {
  const { wakeWord } = useVoiceSettings();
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
            {item.id === 'volume' && volume && (
              <span className="settings-aside">{volumeLabel(volume)}</span>
            )}
            {item.id === 'update' && update?.state === 'available' && (
              <span className="settings-aside">nova!</span>
            )}
            {item.id === 'hey' && (
              <span className="settings-aside">{wakeWord ? HEY_TEXT.yes : HEY_TEXT.no}</span>
            )}
          </li>
        ))}
      </ul>
      <p className="settings-hint">Setas: escolher · A: abrir · B: voltar</p>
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
      <p className="settings-hint">Setas: escolher · A: abrir · B: voltar</p>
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
      <p className="settings-hint">Setas: escolher · A: confirmar · B: voltar</p>
    </>
  );
}

function KeyboardScreen({ view }: { view: Extract<View, { screen: 'keyboard' }> }) {
  const secret = view.purpose !== 'hidden_ssid';
  const title =
    view.purpose === 'hidden_ssid'
      ? 'Nome da rede oculta'
      : view.purpose === 'hidden_password'
        ? `Senha de ${view.ssid} (vazio: rede aberta)`
        : `Senha de ${view.ssid}`;
  return (
    <>
      <h2 className="settings-title">{title}</h2>
      <KeyboardView state={view.keyboard} secret={secret} label={secret ? 'Senha' : 'Texto'} />
      <p className="settings-hint">Setas: mover · A: tecla · ▲: apagar · B: cancelar</p>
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
        <p className="settings-hint">Setas: escolher · A: confirmar · B: voltar</p>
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

function DataScreen({
  view,
  storage,
  progress,
}: {
  view: DataView;
  storage: Storage | null;
  progress: number | null;
}) {
  const hint = <p className="settings-hint">Setas: escolher · A: confirmar · B: voltar</p>;
  switch (view.step) {
    case 'list':
      return (
        <>
          <h2 className="settings-title">Meus dados</h2>
          <p className="settings-status">{DATA_TEXT.intro}</p>
          <ul className="settings-list">
            {DATA_ITEMS.map((item, i) => (
              <li key={item.id} className={i === view.index ? 'selected' : undefined}>
                {item.label}
              </li>
            ))}
          </ul>
          {hint}
        </>
      );
    case 'destinations': {
      const dests = storage?.destinations ?? [];
      return (
        <>
          <h2 className="settings-title">Criar backup</h2>
          <p className="settings-status">{DATA_TEXT.privacy}</p>
          <ul className="settings-list">
            {dests.map((d, i) => (
              <li key={d.id} className={i === view.index ? 'selected' : undefined}>
                {d.kind === 'usb' ? `Pendrive ${d.label}` : d.label}
                <span className="settings-aside">{formatBytes(d.freeBytes)} livres</span>
              </li>
            ))}
            <li className={view.index >= dests.length ? 'selected' : undefined}>Voltar</li>
          </ul>
          {storage && !dests.some((d) => d.kind === 'usb') && (
            <p className="settings-aside">Para levar a cópia, conecte um pendrive.</p>
          )}
          {hint}
        </>
      );
    }
    case 'backups': {
      const list = storage?.backupList ?? [];
      return (
        <>
          <h2 className="settings-title">Restaurar backup</h2>
          {storage && list.length === 0 && <p className="settings-status">{DATA_TEXT.noBackups}</p>}
          <ul className="settings-list settings-scroll">
            {list.map((b, i) => (
              <li
                key={b.id}
                className={i === view.index ? 'selected' : undefined}
                ref={i === view.index ? scrollIntoView : undefined}
              >
                {backupLabel(b.name)}
                {b.beforeRestore && ' (antes de restaurar)'}
                <span className="settings-aside">
                  {b.label} · {formatBytes(b.sizeBytes)}
                </span>
              </li>
            ))}
            <li className={view.index >= list.length ? 'selected' : undefined}>Voltar</li>
          </ul>
          {hint}
        </>
      );
    }
    case 'working':
      return (
        <div className="power-confirm" role="status">
          <p className="power-question">{view.text}</p>
          {progress !== null && (
            <progress className="data-progress" max={1} value={progress}>
              {Math.round(progress * 100)}%
            </progress>
          )}
        </div>
      );
    case 'confirm':
    case 'expired': {
      const question = view.step === 'expired' ? DATA_TEXT.expired : DATA_TEXT.confirm;
      const yes = view.step === 'expired' ? DATA_TEXT.retry : DATA_TEXT.yes;
      return (
        <div className="power-confirm" role="alertdialog" aria-label={question}>
          {view.step === 'confirm' && (
            <p className="power-detail">
              Cópia de {formatDate(view.contents.createdAt)}: {view.contents.adventures}{' '}
              {view.contents.adventures === 1 ? 'aventura' : 'aventuras'}, {view.contents.photos}{' '}
              {view.contents.photos === 1 ? 'foto' : 'fotos'}
              {view.contents.memories ? ' e as memórias' : ''}.
            </p>
          )}
          <p className="power-question">{question}</p>
          <div className="power-choices">
            <span className={!view.yes ? 'selected' : undefined}>{DATA_TEXT.no}</span>
            <span className={view.yes ? 'selected' : undefined}>{yes}</span>
          </div>
          <p className="settings-hint">◀ ▶: escolher · A: confirmar · B: voltar</p>
        </div>
      );
    }
    case 'storage':
      return (
        <>
          <h2 className="settings-title">Armazenamento</h2>
          {storage ? (
            <ul className="settings-list">
              <li>
                Espaço livre
                <span className="settings-aside">{formatBytes(storage.freeBytes)}</span>
              </li>
              <li>
                {storage.adventures} {storage.adventures === 1 ? 'aventura' : 'aventuras'}
                <span className="settings-aside">{formatBytes(storage.adventuresBytes)}</span>
              </li>
              <li>
                {storage.photos} {storage.photos === 1 ? 'foto' : 'fotos'}
                <span className="settings-aside">{formatBytes(storage.photosBytes)}</span>
              </li>
              <li>
                Memórias
                <span className="settings-aside">{formatBytes(storage.memoriesBytes)}</span>
              </li>
              <li>
                Cópias encontradas
                <span className="settings-aside">{storage.backups}</span>
              </li>
            </ul>
          ) : (
            <p className="settings-status">BMO está olhando…</p>
          )}
          <p className="settings-hint">A ou B: voltar</p>
        </>
      );
    case 'result':
      return (
        <div className="power-confirm" role="status">
          <p className="power-question">{view.text}</p>
          <p className="settings-hint">A: continuar</p>
        </div>
      );
  }
}

/** "bmo-backup-20261201-101010.zip" → "01/12/2026 10:10". */
function backupLabel(name: string): string {
  const m = name.match(/(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : name;
}

function VolumeScreen({ status, failed }: { status: VolumeStatus | null; failed: boolean }) {
  return (
    <>
      <h2 className="settings-title">{VOLUME_TEXT.title}</h2>
      <p className="settings-status">{VOLUME_TEXT.explain}</p>
      {failed && !status ? (
        <p className="settings-status">{VOLUME_TEXT.unavailable}</p>
      ) : (
        <p className="settings-volume" aria-label={`Volume ${volumeLabel(status)}`}>
          ◀ <span className="settings-volume-bar">{volumeBar(status?.percent ?? 0)}</span> ▶{' '}
          <strong>{volumeLabel(status)}</strong>
          {status?.adapter === 'simulated' && (
            <span className="settings-aside"> {VOLUME_TEXT.simulated}</span>
          )}
        </p>
      )}
      <p className="settings-hint">{VOLUME_TEXT.hint}</p>
    </>
  );
}

function RestScreen({ index, status }: { index: number; status: RestStatus | null }) {
  return (
    <>
      <h2 className="settings-title">Descanso</h2>
      <p className="settings-status">{REST_TEXT.explain}</p>
      <ul className="settings-list">
        {REST_ITEMS.map((item, i) => (
          <li key={item} className={i === index ? 'selected' : undefined}>
            {REST_TEXT[item]}
            {item === 'auto' && (
              <span className="settings-aside">
                ◀ {status ? restOptionLabel(status.afterMin) : '…'} ▶
              </span>
            )}
          </li>
        ))}
      </ul>
      {status?.brightness.control === 'visual' && (
        <p className="settings-help">{REST_TEXT.visual}</p>
      )}
      <p className="settings-hint">Setas: escolher · ◀ ▶ ou A: mudar · B: voltar</p>
    </>
  );
}

function HeyScreen({ index }: { index: number }) {
  const settings = useVoiceSettings();
  const voice = useVoiceStatus();
  const level = SENSITIVITY[sensitivityIndex(settings.wakeThreshold)];
  // The listener stays off in the settings; a failure from the last try is still shown.
  const failed = settings.wakeWord && (voice.wake === 'unavailable' || voice.wake === 'error');
  return (
    <>
      <h2 className="settings-title">{HEY_TEXT.title}</h2>
      <p className="settings-status">{HEY_TEXT.explain}</p>
      <ul className="settings-list">
        {HEY_ITEMS.map((item, i) => (
          <li key={item} className={i === index ? 'selected' : undefined}>
            {HEY_TEXT[item]}
            {item === 'on' && (
              <span className="settings-aside">
                ◀ {settings.wakeWord ? HEY_TEXT.yes : HEY_TEXT.no} ▶
              </span>
            )}
            {item === 'sensitivity' && <span className="settings-aside">◀ {level?.label} ▶</span>}
          </li>
        ))}
      </ul>
      {failed ? (
        <p className="settings-status">
          {HEY_TEXT.failed} {voice.wakeError}
        </p>
      ) : (
        <p className="settings-help">{HEY_TEXT.sensitivityHelp}</p>
      )}
      <p className="settings-hint">{HEY_TEXT.hint}</p>
    </>
  );
}

function UpdateScreen({ index, status }: { index: number; status: UpdateStatus | null }) {
  if (installing(status)) {
    return (
      <>
        <h2 className="settings-title">{UPDATE_TEXT.title}</h2>
        <p className="settings-status">{UPDATE_TEXT.installing}</p>
        <p className="settings-help">{UPDATE_TEXT.installingDetail}</p>
      </>
    );
  }
  const items = updateItems(status);
  const available = status?.state === 'available';
  return (
    <>
      <h2 className="settings-title">{UPDATE_TEXT.title}</h2>
      <p className="settings-status">{statusLine(status)}</p>
      {status?.current && (
        <p className="settings-help">
          {available && status.latest
            ? `Agora: ${versionLabel(status.current)} → nova: ${versionLabel(status.latest)}`
            : `Versão: ${versionLabel(status.current)}`}
        </p>
      )}
      {available && status.notes.length > 0 && (
        <ul className="settings-notes">
          {status.notes.slice(0, 4).map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      <ul className="settings-list">
        {items.map((item, i) => (
          <li key={item} className={i === index ? 'selected' : undefined}>
            {UPDATE_TEXT[item]}
          </li>
        ))}
      </ul>
      <p className="settings-hint">{UPDATE_TEXT.hint}</p>
    </>
  );
}
