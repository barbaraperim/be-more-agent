import { useEffect, useRef, useState } from 'react';
import type { VideoAction, VideoStatus } from '../../protocol/events';
import { buttons } from '../../services/input';
import {
  stateIcon,
  VideoController,
  videoButton,
  videoLine,
  type VideoDeps,
  type VideoQueue,
  type VideoView,
} from './videoPlayer';
import './video.css';

/**
 * The video mode (docs/video-mode.md): a YouTube video over BMO's face, 800×450 on the
 * device, with one line under it (never over it: YouTube's rules). While BMO's face is
 * needed (a conversation, the camera, the Spotify QR code) the video pauses and hides.
 */
export function VideoMode({
  queue,
  control,
  blocked,
  wakeListening,
  onLeave,
  onTalk,
  report,
  deps,
}: {
  queue: VideoQueue;
  /** The last voice request ("pausa o vídeo"); a new `id` is a new request. */
  control: { action: VideoAction; id: number } | null;
  blocked: boolean;
  /** "Hey BMO" is listening: shown under the video, since nothing may cover it. */
  wakeListening: boolean;
  onLeave: () => void;
  onTalk: () => void;
  report: (seq: number, index: number, status: VideoStatus) => void;
  /** Tests only. */
  deps?: Partial<VideoDeps>;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const player = useRef<VideoController | null>(null);
  const [view, setView] = useState<VideoView | null>(null);
  const latest = useRef({ queue, report, onLeave, onTalk, blocked, control, deps });
  latest.current = { queue, report, onLeave, onTalk, blocked, control, deps };
  const hidden = useRef(false);
  hidden.current = view?.hidden ?? blocked;
  const lastControl = useRef(control?.id ?? null);

  // One player while the mode is open; destroyed (the video stops) when it closes.
  useEffect(() => {
    const host = frame.current;
    if (!host) return;
    const now = latest.current;
    const c = new VideoController(host, now.queue, {
      ...now.deps,
      report: (seq, index, status) => latest.current.report(seq, index, status),
      onView: setView,
    });
    c.setBlocked(now.blocked);
    c.start();
    player.current = c;
    return () => {
      c.destroy();
      player.current = null;
    };
  }, []);

  useEffect(() => player.current?.setQueue(queue), [queue]);
  useEffect(() => player.current?.setBlocked(blocked), [blocked]);
  useEffect(() => {
    if (!control || control.id === lastControl.current) return;
    lastControl.current = control.id;
    player.current?.control(control.action);
  }, [control]);

  useEffect(
    () =>
      buttons.subscribe((button, action) => {
        // While BMO's face shows, the buttons belong to the conversation (B cancels it).
        if (action !== 'press' || hidden.current) return;
        const effect = videoButton(button);
        if (effect.kind === 'leave') latest.current.onLeave();
        else if (effect.kind === 'talk') latest.current.onTalk();
        else player.current?.press(effect);
      }),
    [],
  );

  const v = view;
  return (
    <div
      className={v?.hidden ? 'video video-hidden' : 'video'}
      role="region"
      aria-label="Modo vídeo"
      aria-hidden={v?.hidden || undefined}
    >
      <div className="video-frame" ref={frame} />
      <div className="video-strip">
        <span className="video-state" aria-hidden="true">
          {stateIcon(v?.status ?? 'loading')}
        </span>
        {v && v.count > 1 && (
          <span className="video-index">
            {v.index + 1}/{v.count}
          </span>
        )}
        <span className="video-title">{videoLine(v)}</span>
        {wakeListening && (
          <span className="video-wake" title="O microfone só procura “Hey BMO”, aqui mesmo">
            <span className="wake-dot" aria-hidden="true" />
            “Hey BMO”
          </span>
        )}
        {v && (
          <span className="video-volume" aria-label={`Volume ${v.volume}%`}>
            🔊 {v.volume}
          </span>
        )}
      </div>
    </div>
  );
}
