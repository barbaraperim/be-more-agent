import { useState } from 'react';
import type { VideoAction, VideoStatus } from '../../protocol/events';
import { VideoMenu, type VideoMenuApi } from './VideoMenu';
import { newMenu, type MenuState } from './videoMenu';
import { VideoMode } from './VideoMode';
import type { VideoQueue } from './videoPlayer';

/**
 * The video mode (docs/video-mode.md): the player while there is a list, else the menu.
 * The menu's state lives here, so B on the player comes back to the list it was picked
 * from (search results or one of her lists), with the typed text.
 */
export function VideoScreen({
  queue,
  control,
  blocked,
  wakeListening,
  onLeave,
  onMenu,
  onTalk,
  report,
  menuApi,
}: {
  queue: VideoQueue | null;
  control: { action: VideoAction; id: number } | null;
  blocked: boolean;
  wakeListening: boolean;
  /** B on the menu: back to BMO's face. */
  onLeave: () => void;
  /** B on the player: the video stops, back to the menu. */
  onMenu: () => void;
  onTalk: () => void;
  report: (seq: number, index: number, status: VideoStatus) => void;
  menuApi?: VideoMenuApi;
}) {
  const [menu, setMenu] = useState<MenuState>(newMenu);
  if (queue) {
    return (
      <VideoMode
        queue={queue}
        control={control}
        blocked={blocked}
        wakeListening={wakeListening}
        onLeave={onMenu}
        onTalk={onTalk}
        report={report}
      />
    );
  }
  return (
    <VideoMenu
      state={menu}
      setState={setMenu}
      blocked={blocked}
      onLeave={onLeave}
      onTalk={onTalk}
      api={menuApi}
    />
  );
}
