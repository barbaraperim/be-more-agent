import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ConnectionBadge } from './components/ConnectionBadge';
import { DevPanel } from './components/DevPanel';
import { MessageBubble } from './components/MessageBubble';
import { useFacePreview } from './dev/facePreview';
import { CloudBadge } from './features/assistant/CloudBadge';
import { CameraCapture, CameraIndicator } from './features/camera/CameraCapture';
import { SpeechBubble } from './features/assistant/SpeechBubble';
import { Face } from './features/face/Face';
import { faceState } from './features/face/look';
import { GameHost } from './features/games/core/GameHost';
import type { GameEndReason } from './features/games/core/types';
import { MusicMode } from './features/music/MusicMode';
import { startSpotifyWebPlayer, type SpotifyWebPlayer } from './features/music/webPlayer';
import { checkRestore } from './features/settings/data';
import { Settings } from './features/settings/Settings';
import { ShutdownScreen } from './features/settings/ShutdownScreen';
import { SpotifyPairing } from './features/music/SpotifyPairing';
import { PhotoGallery } from './features/photos/PhotoGallery';
import { faceNeeded } from './features/video/videoPlayer';
import { VideoScreen } from './features/video/VideoScreen';
import { screenCall } from './services/screenApi';
import { MicIndicator } from './features/voice/MicIndicator';
import { useVoice, voiceController } from './features/voice/useVoice';
import { useBmo } from './hooks/useBmo';
import { useFpsReport } from './hooks/useFpsReport';
import type { VideoStatus } from './protocol/events';
import { buttons } from './services/input';
import { STANDALONE, STANDALONE_GAME } from './standalone';

/** `?kiosk` in development: the screen alone, as on the device. */
const KIOSK = new URLSearchParams(window.location.search).has('kiosk');
const WITH_DEV_SHELL = import.meta.env.DEV && !STANDALONE && !KIOSK;
// Loaded only in development: production builds contain no dashboard code.
const DevShell = WITH_DEV_SHELL ? lazy(() => import('./dev/DevShell')) : null;

export function App() {
  const { state, status, dispatch, send } = useBmo();
  const preview = useFacePreview();

  useEffect(() => buttons.attachKeyboard(window), []);
  // BMO's own Spotify speaker (the web player): started once, never on each reconnect (that
  // would cut the music). It also holds Spotify's seat in the audio focus.
  const spotify = useRef<SpotifyWebPlayer | null>(null);
  useEffect(() => {
    if (STANDALONE) return;
    const player = startSpotifyWebPlayer();
    spotify.current = player;
    return () => {
      player.stop();
      spotify.current = null;
    };
  }, []);
  // Just connected by QR code: start playing here now, not at the next minute's check.
  const pairingStatus = state.pairing?.status;
  useEffect(() => {
    if (pairingStatus === 'connected') spotify.current?.refresh();
  }, [pairingStatus]);
  // A restore that ended while this screen was away (reloaded, disconnected, or BMO finished
  // it when starting again): drop the game's browser copies once, and reload so no game in
  // memory holds the old adventure (docs/backup.md).
  useEffect(() => {
    if (STANDALONE || status !== 'open') return;
    void checkRestore().then((dropped) => dropped && window.location.reload());
  }, [status]);
  // While a game is open: its frame rate, so the backend keeps local AI out of its way.
  useFpsReport(!STANDALONE && state.gameId !== null && status === 'open', send);
  const say = useCallback((text: string) => dispatch({ type: 'show_message', text }), [dispatch]);
  const voice = useVoice(state, send, say, !STANDALONE && status === 'open');
  // The triangle's tap in the music and video modes: talk to BMO hands-free (A is play/pause
  // there).
  const talk = useCallback(() => void voiceController().tap(), []);

  // Standalone (GitHub Pages): back on the face, the triangle / red button or a tap opens
  // the game again.
  const openGame = useCallback(
    () => dispatch({ type: 'open_game', gameId: STANDALONE_GAME }),
    [dispatch],
  );
  useEffect(() => {
    if (!STANDALONE || state.gameId) return;
    return buttons.subscribe((button, action) => {
      if (action === 'press' && (button === 'select' || button === 'start' || button === 'a'))
        openGame();
    });
  }, [state.gameId, openGame]);

  const dismissPairing = useCallback(() => dispatch({ type: 'pairing_dismissed' }), [dispatch]);
  const expireMessage = useCallback(
    (id: number) => dispatch({ type: 'message_expired', id }),
    [dispatch],
  );
  const gameStarted = useCallback(
    (gameId: string) => send({ type: 'game_started', gameId }),
    [send],
  );
  const gameEnded = useCallback(
    (gameId: string, reason: GameEndReason, score?: number) => {
      dispatch({ type: 'game_closed_locally' });
      send({ type: 'game_ended', gameId, reason, ...(score !== undefined && { score }) });
    },
    [dispatch, send],
  );

  const leavePhotos = useCallback(() => send({ type: 'photos_closed' }), [send]);
  const photosOpen = !STANDALONE && status === 'open' && !state.gameId && state.mode === 'photos';
  const leaveMusic = useCallback(() => send({ type: 'overlay_closed', overlay: 'music' }), [send]);
  const musicOpen = !STANDALONE && status === 'open' && !state.gameId && state.mode === 'music';
  const leaveVideo = useCallback(() => send({ type: 'overlay_closed', overlay: 'video' }), [send]);
  // B on the player: the video stops, the menu shows; the backend forgets the list.
  const videoMenu = useCallback(() => {
    dispatch({ type: 'video_menu' });
    void screenCall('/api/video/menu', {}).catch(() => undefined);
  }, [dispatch]);
  const reportVideo = useCallback(
    (seq: number, index: number, status: VideoStatus) =>
      send({ type: 'video_state', seq, index, status }),
    [send],
  );
  // Not tied to the connection like the others: a short reconnect must not stop the video.
  const videoOpen = !STANDALONE && !state.gameId && state.mode === 'video';
  // BMO's face is needed: the video pauses and hides (docs/video-mode.md).
  const videoBlocked = faceNeeded({
    assistant: state.assistant.state,
    talking: voice.talking,
    capture: state.capture !== null,
    pairing: state.pairing !== null,
  });
  const leaveSettings = useCallback(
    () => send({ type: 'overlay_closed', overlay: 'settings' }),
    [send],
  );
  const settingsOpen =
    !STANDALONE && status === 'open' && !state.gameId && state.mode === 'settings';
  const shuttingDown = !STANDALONE && state.mode === 'shutdown';
  const resting = !STANDALONE && status === 'open' && state.mode === 'sleep';
  const yawning = useYawn(resting);

  const speech = state.gameId ? null : state.assistant.speech;
  const screen = (
    <main className={resting ? 'screen resting' : 'screen'}>
      {state.gameId ? (
        <GameHost
          key={state.gameId}
          gameId={state.gameId}
          resume={state.resumeGame}
          onStarted={gameStarted}
          onEnded={gameEnded}
        />
      ) : (
        <Face
          expression={state.expression}
          speaking={state.speaking || voice.talking}
          animation={state.animation}
          yawning={yawning}
          assistantState={
            (import.meta.env.DEV && preview) ||
            faceState(state.assistant.state, voice.talking, voice.tts !== 'text')
          }
          onTouch={() => (STANDALONE ? openGame() : send({ type: 'touch', target: 'face' }))}
          fleeOnTouch={!STANDALONE}
        />
      )}
      {photosOpen && (
        <PhotoGallery
          rev={state.photosRev}
          busy={state.capture !== null}
          onLeave={leavePhotos}
          say={say}
        />
      )}
      {musicOpen && <MusicMode onLeave={leaveMusic} onTalk={talk} say={say} />}
      {videoOpen && (
        <VideoScreen
          queue={state.video}
          control={state.videoControl}
          blocked={videoBlocked}
          wakeListening={voice.wake === 'listening'}
          onLeave={leaveVideo}
          onMenu={videoMenu}
          onTalk={talk}
          report={reportVideo}
        />
      )}
      {settingsOpen && <Settings onLeave={leaveSettings} powerConfirm={state.powerConfirm} />}
      {shuttingDown && <ShutdownScreen />}
      {/* Written only when not said aloud (text voice, or the voice broke): VoiceStatus.showText. */}
      <SpeechBubble speech={voice.showText ? speech : null} />
      <MicIndicator voice={voice} />
      {state.capture && <CameraCapture key={state.capture.captureId} request={state.capture} />}
      <CameraIndicator />
      {state.pairing && (
        <SpotifyPairing
          key={state.pairing.url}
          pairing={state.pairing}
          onDismiss={dismissPairing}
        />
      )}
      {!STANDALONE && <CloudBadge route={state.assistant.route} />}
      {!speech && <MessageBubble message={state.message} onExpire={expireMessage} />}
      {!STANDALONE && <ConnectionBadge status={status} />}
      {import.meta.env.DEV && <DevPanel />}
    </main>
  );

  if (!DevShell) return screen;
  return (
    <Suspense fallback={screen}>
      <DevShell state={state} status={status} send={send}>
        {screen}
      </DevShell>
    </Suspense>
  );
}

/** True for a moment after BMO starts resting: he yawns, then closes his eyes. */
function useYawn(resting: boolean, ms = 1400): boolean {
  const [yawning, setYawning] = useState(false);
  useEffect(() => {
    if (!resting) {
      setYawning(false);
      return;
    }
    setYawning(true);
    const t = setTimeout(() => setYawning(false), ms);
    return () => clearTimeout(t);
  }, [resting, ms]);
  return yawning;
}
