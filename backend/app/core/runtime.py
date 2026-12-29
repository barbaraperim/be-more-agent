"""Wires the long-lived objects together. One instance per running app."""

import asyncio
import getpass
import logging
import os
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from app.assistant.camera import CameraBroker
from app.assistant.context import ContextBuilder, ConversationHistory
from app.assistant.db import open_db
from app.assistant.local_models import LocalModelManager, LocalModelOptions
from app.assistant.memory import MemoryStore
from app.assistant.orchestrator import ConversationOrchestrator, OrchestratorConfig, ToolServices
from app.assistant.personality import load_personality
from app.assistant.providers import AIProviderRouter, build_router
from app.assistant.resources import ResourceMonitor, ResourcePolicy, ResourceThresholds
from app.assistant.simulation import Simulation
from app.assistant.speech import PiperTTS, SpeechRouter, create_stt
from app.assistant.speech.bmo_voice import BmoVoice
from app.assistant.spotify import SpotifyService
from app.assistant.spotify_pairing import PairingStatus, SpotifyPairing
from app.assistant.tools import ToolRegistry, default_tools
from app.assistant.usage import AIUsageManager
from app.assistant.web_search import WebSearchService, create_web_search
from app.backup.archive import DataDirs
from app.backup.service import BackupService, Locks
from app.core.config import REPO_ROOT, Settings
from app.core.hub import ConnectionHub
from app.device.controller import DeviceController
from app.device.rest import Backlight, RestPolicy
from app.device.updates import Updates
from app.device.volume import VolumeAdapter, create_volume
from app.game.adventure import ACK_FACES, Acknowledger, AdventureLedger, acknowledgement
from app.hardware import Hardware, MockHardware, create_hardware
from app.music.player import MusicPlayer
from app.network.manager import NetworkStatus, create_network
from app.network.service import NetworkService, internet_missing
from app.photos import PhotoAlbum, PhotoStore
from app.photos.share import PhotoShares, probe
from app.power.adapter import PowerAction, create_power
from app.power.coordinator import PowerService, Step
from app.protocol import (
    AppModeEvent,
    AssistantModelCallEvent,
    AssistantRouteEvent,
    AssistantStateEvent,
    ButtonAction,
    ButtonName,
    HardwareButtonEvent,
    PowerConfirmEvent,
    ShowMessageEvent,
    SpotifyPairingEvent,
)
from app.saves import SaveFileStore
from app.video.account import YouTubeAccount
from app.video.session import VideoSession
from app.video.youtube import YouTubeSearch

log = logging.getLogger(__name__)


def _log_button_failure(future: Any) -> None:
    """A physical press that failed on the event loop is logged, never silently dropped."""
    if future.cancelled():
        return
    exc = future.exception()
    if exc is not None:
        log.error("hardware button failed: %r", exc, exc_info=exc)


WAKE_FACE_S = 6.0  # waking up: a face for a moment, the serene one most often (docs/faces.md)


def _async(fn: Callable[[], Any]) -> Callable[[], Awaitable[None]]:
    async def run() -> None:
        fn()

    return run


class RuntimeDevice:
    """The device as the assistant sees it (DeviceBridge). Backend-side knowledge only:
    browser microphone/camera are reported by the screen itself."""

    def __init__(self, runtime: "Runtime") -> None:
        self._rt = runtime

    async def set_expression(self, value: str) -> None:
        await self._rt.controller.set_expression(value)  # type: ignore[arg-type]

    def game_open(self) -> bool:
        return self._rt.controller.state.game_id is not None

    def capabilities(self) -> set[str]:
        sim = self._rt.simulation
        caps = {"screen", "buttons", "game"}
        if self._rt.memory is not None:
            caps.add("memory")
        # The screen's camera (Browser Mode). A missing or refused camera is found out when
        # BMO tries, and explained in its own words.
        # ... and only if some provider can look at a photo now (not in local-only mode).
        # The Pi's camera module (Picamera2) needs no screen to take the still.
        has_camera = self._rt.camera.device is not None or self._rt.hub.client_count > 0
        if self._rt.settings.camera_enabled and has_camera and self._rt.provider.can_see():
            caps.add("camera")
        # Keeping a photo needs a camera but no model: works offline.
        if self._rt.settings.camera_enabled and has_camera:
            caps.add("photos")
        if not sim.internet_loss:
            caps.add("internet")
            # Searching sends the search words out: never in local-only mode.
            if self._rt.web_search is not None and not self._rt.provider.prefs.local_only:
                caps.add("web_search")
        # Music tools exist once Spotify is set up, connected or not: "toca X" before
        # connecting gets an honest "connect first" instead of a model guessing.
        if self._rt.spotify.configured:
            caps.add("music")
        if self._rt.spotify_pairing.available:
            caps.add("music_pairing")
        # Like music: the video tools exist once a YouTube key is set (offline, "mostra o
        # clipe" gets an honest "no internet").
        if self._rt.video.configured:
            caps.add("video")
        if not isinstance(self._rt.hardware, MockHardware) and not sim.gpio_unavailable:
            caps.add("gpio")
        return caps

    def device_status(self) -> dict[str, Any]:
        sim = self._rt.simulation
        settings = self._rt.settings
        battery: dict[str, Any] = {"available": False}
        if sim.low_battery:
            battery = {"available": True, "percent": 8, "simulated": True}
        return {
            "mode": settings.device_mode,
            "hardware": settings.hardware,
            "gpio": "gpio" in self.capabilities(),
            "connectivity": "offline" if sim.internet_loss else "online",
            "battery": battery,
            "camera": "camera" in self.capabilities(),
            "gameOpen": self.game_open(),
            "appMode": self._rt.controller.mode,
        }


class RuntimeGame:
    """The game for the assistant's tools: open it, and metadata only (never save content)."""

    def __init__(self, runtime: "Runtime") -> None:
        self._rt = runtime

    def status(self) -> dict[str, Any]:
        slots = self._rt.saves.list_slots()
        saved = [s["savedAt"] for s in slots if s.get("savedAt")]
        return {
            "open": self._rt.controller.state.game_id is not None,
            "title": "Be More Affection",
            "hasSave": bool(saved),
            "lastSavedAt": max(saved) if saved else None,
        }

    async def open(self, resume: bool) -> None:
        if self._rt.controller.state.game_id is None:
            await self._rt.controller.open_game(resume=resume)


@dataclass
class Runtime:
    settings: Settings
    hub: ConnectionHub = field(default_factory=ConnectionHub)
    hardware: Hardware = field(init=False)
    controller: DeviceController = field(init=False)
    saves: SaveFileStore = field(init=False)
    simulation: Simulation = field(default_factory=Simulation)
    provider: AIProviderRouter = field(init=False)
    local_models: LocalModelManager = field(init=False)
    resources: ResourceMonitor = field(init=False)
    policy: ResourcePolicy = field(init=False)
    usage: AIUsageManager = field(init=False)
    assistant: ConversationOrchestrator = field(init=False)
    stt: SpeechRouter = field(init=False)
    web_search: WebSearchService | None = field(init=False, default=None)
    tts: PiperTTS = field(init=False)
    device: RuntimeDevice = field(init=False)
    memory: MemoryStore | None = field(init=False)
    camera: CameraBroker = field(init=False)
    hardware_error: str | None = field(default=None, init=False)
    spotify: SpotifyService = field(init=False)
    spotify_pairing: SpotifyPairing = field(init=False)
    music: MusicPlayer = field(init=False)
    video: VideoSession = field(init=False)
    network: NetworkService = field(init=False)
    power: PowerService = field(init=False)
    volume: VolumeAdapter = field(init=False)
    photos: PhotoAlbum = field(init=False)
    shares: PhotoShares = field(init=False)
    backups: BackupService = field(init=False)
    rest: RestPolicy = field(init=False)
    backlight: Backlight = field(init=False)
    # Does the QR code's address answer? (tests replace it; app/photos/share.py)
    share_probe: Any = field(default=None, init=False)
    _loop: asyncio.AbstractEventLoop | None = field(default=None, init=False)
    _background: set[asyncio.Task[None]] = field(default_factory=set, init=False)

    def __post_init__(self) -> None:
        s = self.settings
        self.controller = DeviceController(emit=self.emit)
        self.hardware = create_hardware(s)
        self.saves = SaveFileStore(s.save_dir)
        # The adventure's read-only projection, and the small lines on the way back from it.
        self.adventure = AdventureLedger(self.saves)
        self.acknowledger = Acknowledger(self.saves.root)
        self._adventure_before: dict[str, Any] | None = None
        self.device = RuntimeDevice(self)

        db = open_db(s.assistant_data_dir / "assistant.db")
        self.memory = MemoryStore(db) if s.assistant_memory_enabled else None
        self.camera = CameraBroker(
            self.emit,
            screens=lambda: self.hub.client_count,
            available=lambda: s.camera_enabled and not self.simulation.missing_camera,
            max_size=s.camera_max_size,
            countdown_ms=s.camera_countdown_ms,
            device=self._device_camera(),
        )
        self.photos = PhotoAlbum(
            PhotoStore(s.photos_dir, max_photos=s.photos_max, min_free_mb=s.photos_min_free_mb),
            self.camera,
            self.emit,
            max_size=s.photos_max_size,
            thumb_size=s.photos_thumb_size,
            countdown_ms=s.photos_countdown_ms,
        )
        self.shares = PhotoShares(ttl_s=s.photos_share_ttl_s)
        self.share_probe = probe
        self.photos.show = self.controller.open_photos
        self.photos.shown = lambda: self.controller.state.photos_open

        self.spotify = SpotifyService(
            client_id=s.spotify_client_id,
            redirect_uri=s.spotify_redirect_uri
            or f"http://127.0.0.1:{s.port}/api/spotify/callback",
            token_file=s.assistant_data_dir / "spotify.json",
            device_name=s.spotify_device_name,
        )
        self.music = MusicPlayer(
            self.spotify,
            poll_s=s.music_poll_s,
        )
        # The video mode (docs/video-mode.md): YouTube search here, the player on the screen.
        self.video = VideoSession(
            YouTubeSearch(s.youtube_api_key),
            self.controller,
            self.emit,
            YouTubeAccount(
                s.youtube_client_id,
                s.youtube_client_secret,
                s.assistant_data_dir / "youtube.json",
            ),
        )
        self.controller.on_video_state = self.video.report
        self.controller.on_video_menu = self.video.menu
        self.network = NetworkService(
            create_network(s.network_adapter, s.device_mode),
            on_change=self._network_changed,
            on_status=self._network_status,
        )
        self.spotify_pairing = SpotifyPairing(
            self.spotify,
            relay_uri=s.spotify_relay_uri,
            port=s.spotify_pair_port,
            host=s.spotify_pair_host,
            on_status=self._pairing_status,
        )

        self.local_models = LocalModelManager(
            s.ollama_base_url,
            LocalModelOptions(
                enabled=s.ollama_enabled,
                model=s.ollama_model,
                context_size=s.ollama_context_size,
                keep_alive=s.ollama_keep_alive,
                num_thread=s.ollama_num_thread,
                tools=s.ollama_tools,
            ),
            max_concurrent=s.ollama_max_concurrent_requests,
            timeout_s=s.ollama_timeout_s,
        )
        self.resources = ResourceMonitor(
            active_inference=lambda: self.local_models.active_count,
            app_mode=lambda: self.controller.mode,
        )
        self.controller.on_fps = self.resources.report_fps
        self.policy = ResourcePolicy(
            self.resources,
            ResourceThresholds(
                min_free_memory_mb=s.local_min_free_memory_mb,
                max_cpu_temp_c=s.local_max_cpu_temp_c,
                max_cpu_percent=s.local_max_cpu_percent,
                allow_during_game=s.local_allow_during_game,
            ),
        )
        self.usage = AIUsageManager(
            s.assistant_data_dir / "usage.json",
            daily_limit=s.ai_daily_request_limit,
            min_interval_ms=s.ai_min_interval_ms,
            timezone=s.timezone,
        )
        self.provider = build_router(
            s,
            lambda: self.simulation,
            local=self.local_models,
            policy=self.policy,
            usage_dir=s.assistant_data_dir,
            timezone=s.timezone,
        )
        self.provider.on_event = self._route_event
        self.provider.metered = self.usage
        self.stt = create_stt(
            s,
            lambda: self.simulation,
            lambda: self.provider.prefs.local_only,
            offline=lambda: self.provider.network_offline,
        )
        self.stt.on_event = self._route_event
        self.web_search = create_web_search(s)
        self.tts = PiperTTS(
            s.piper_bin,
            s.piper_model,
            length_scale=s.piper_length_scale,
            voice=BmoVoice(
                enabled=s.bmo_voice,
                pitch_hz=s.bmo_voice_pitch_hz,
                intonation=s.bmo_voice_intonation,
                timbre=s.bmo_voice_timbre,
                presence=s.bmo_voice_presence,
                length=s.bmo_voice_length,
                frame_ms=s.bmo_voice_frame_ms,
            ),
        )
        self.assistant = ConversationOrchestrator(
            provider=self.provider,
            tools=ToolRegistry(default_tools(s.web_search_timeout_s)),
            context=ContextBuilder(
                load_personality(s.personality_file),
                timezone=s.timezone,
                token_budget=s.ai_context_token_budget,
                max_output_tokens=s.ai_max_output_tokens,
            ),
            history=ConversationHistory(s.ai_history_turns),
            usage=self.usage,
            device=self.device,
            emit=self.emit,
            simulation=lambda: self.simulation,
            services=ToolServices(
                memory=self.memory,
                game=RuntimeGame(self),
                adventure=self.adventure,
                camera=self.camera,
                music=self.spotify,
                music_pairing=self.spotify_pairing,
                photos=self.photos,
                web_search=self.web_search,
                show_music=self.show_music,
                open_power=self.open_power_confirm,
                video=self.video,
            ),
            stt=self.stt,
            config=OrchestratorConfig(
                timezone=s.timezone,
                timeout_s=s.ai_timeout_s,
                max_retries=s.ai_max_retries,
                retry_base_s=s.ai_retry_base_s,
                max_model_iterations=s.ai_max_model_iterations,
                max_tool_calls=s.ai_max_tool_calls,
                speech_safety_timeout_s=s.speech_safety_timeout_s,
                stt_language=s.stt_language,
                stt_max_seconds=s.stt_max_seconds,
            ),
        )
        self.controller.assistant = self.assistant
        self.controller.on_game = self._game_changed
        self.volume = create_volume(s.volume_adapter, s.device_mode)
        self.power = PowerService(
            create_power(s.power_adapter, s.device_mode),
            self._shutdown_steps,
            set_shutting_down=self.controller.set_shutting_down,
            on_failed=self._power_failed,
        )
        self.backups = BackupService(
            DataDirs(s.save_dir, s.photos_dir, s.assistant_data_dir),
            s.backup_dir,
            db=lambda: db,
            locks=Locks(
                saves=self.saves._lock,
                photos=self.photos.store._lock,
                reset_photos=self._reset_photos,
                # The game folder's other writers: the adventure projection, BMO's notes.
                others=(self.adventure._lock, self.acknowledger.lock),
            ),
            busy_reason=self._backup_busy,
            stopping=lambda: self.power.busy,
            usb_roots=[Path(r.replace("{user}", getpass.getuser())) for r in s.backup_usb_roots],
        )
        self.backups.recover_on_start()
        # Resting (docs/rest-mode.md): the timer, the lines, the backlight.
        self.rest = RestPolicy(s.assistant_data_dir, default_after_min=s.rest_after_min)
        # New versions from GitHub, offered on the screen (docs/updates.md).
        self.updates = Updates(
            REPO_ROOT,
            s.assistant_data_dir / "updates.json",
            Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local" / "state")
            / "bmo"
            / "upgrade.json",
            enabled=Updates.wanted(s.update_check, s.device_mode, REPO_ROOT),
            can_install=Updates.installable(s.device_mode, REPO_ROOT),
            remote=s.update_remote,
            branch=s.update_branch,
        )
        self.backlight = Backlight(s.backlight_dir)
        self._was_resting = False
        self.controller.on_activity = self.rest.activity
        caps = self.provider.capabilities()
        log.info(
            "assistant: provider=%s model=%s configured=%s", caps.name, caps.model, caps.configured
        )

    async def emit(self, event: BaseModel) -> None:
        """Everything sent to the screens goes through here; the application mode follows
        the assistant state (sleep). Opening the RPG unloads local models."""
        await self.hub.broadcast(event)
        if isinstance(event, AssistantStateEvent):
            await self.controller.sync_mode()
            await self._rest_changed(event.state == "sleeping", event.state)
        if (
            isinstance(event, AppModeEvent)
            and event.mode == "game"
            and self.settings.ollama_unload_in_game
        ):
            task = asyncio.create_task(self.local_models.unload_all_if_loaded())
            self._background.add(task)
            task.add_done_callback(self._background.discard)

    async def _route_event(self, kind: str, data: dict[str, Any]) -> None:
        rid = data.get("requestId")
        if kind == "route":
            await self.emit(
                AssistantRouteEvent(
                    request_id=rid,
                    provider=data["provider"],
                    model=data.get("model"),
                    reason=data["reason"][:200],
                    cloud=data["cloud"],
                    sends=data["sends"],
                    fallback_from=data.get("fallbackFrom"),
                )
            )
        else:
            await self.emit(
                AssistantModelCallEvent(
                    request_id=rid,
                    provider=data["provider"],
                    model=data.get("model"),
                    ok=data["ok"],
                    error=data.get("error"),
                    ttft_ms=data.get("ttftMs"),
                    total_ms=data["totalMs"],
                    input_tokens=data.get("inputTokens"),
                    output_tokens=data.get("outputTokens"),
                    tokens_per_second=data.get("tokensPerSecond"),
                )
            )

    async def show_music(self, auto: bool = False) -> bool:
        """Open the music mode. ``auto`` (a song just started): only over BMO's idle face,
        never replacing the gallery or the settings, never over the game."""
        if auto and self.controller.mode != "companion":
            return False
        return await self.controller.open_music()

    async def _network_status(self, status: NetworkStatus) -> None:
        """Whether there is internet, from NetworkManager's connectivity check: the assistant
        goes local before a model call fails, and the face shows it (docs/assistant.md §3d)."""
        offline = internet_missing(status)
        if offline is None or offline == self.provider.network_offline:
            return
        log.info("internet %s", "lost" if offline else "back")
        self.provider.set_network_offline(offline)
        await self.assistant.network_changed(online=not offline)

    async def _network_changed(self, old: NetworkStatus, new: NetworkStatus) -> None:
        """BMO changed networks (or lost/regained internet): what was tied to the old address
        stops, what needs the internet is asked again. Saves and photos are untouched."""
        if (old.connected, old.ssid) != (new.connected, new.ssid):
            log.info("network changed: connected=%s", new.connected)
            self.shares.revoke_all()  # their QR codes point at the old address
            await self.spotify_pairing.cancel()  # same for the Spotify QR code
        self.music.network_changed()

    async def open_power_confirm(self, action: PowerAction) -> bool:
        """Voice or the assistant asked to turn BMO off: only the confirmation dialog opens.
        Turning off still takes a button on the screen (docs/power.md)."""
        if not await self.controller.open_overlay("settings"):
            return False
        await self.emit(PowerConfirmEvent(action=action))
        return True

    def _shutdown_steps(self, action: PowerAction) -> list[Step]:
        """What happens before the power goes, in order (docs/power.md). The screen saw
        ``app_mode: shutdown`` when new work was blocked and stops its microphone, wake word,
        and sounds by itself; ``screen`` gives it a moment."""

        async def cancel_captures() -> None:
            for cid in self.camera.pending:
                self.camera.fail(cid, "cancelled")

        async def flush() -> None:
            await asyncio.to_thread(os.sync)  # saves, photos and memory are already fsynced

        return [
            Step("screen", lambda: asyncio.sleep(1.5), 3.0),
            # A backup or restore under way ends first; never cut one: if it takes longer,
            # BMO stays on (a restore is recoverable anyway, docs/backup.md).
            Step("backup", self.backups.wait_idle, 600.0, critical=True),
            Step("assistant", self.assistant.shutdown, 5.0),
            Step("camera", cancel_captures, 2.0),
            Step("shares", _async(self.shares.revoke_all), 1.0),
            Step("pairing", self.spotify_pairing.cancel, 3.0),
            Step("music", self.music.pause_local, 4.0),
            Step("flush", flush, 15.0, critical=True),
        ]

    async def _game_changed(self, opened: bool) -> None:
        """The game opened (remember where the adventure was) or closed (maybe one line)."""
        if opened:
            self._adventure_before = await asyncio.to_thread(self.adventure.snapshot)
            return
        before, self._adventure_before = self._adventure_before, None
        self._spawn(self._acknowledge(before))

    async def _acknowledge(self, before: dict[str, Any] | None, wait_s: float = 2.0) -> None:
        """At most one pre-written line for what is new since the game opened (docs/adventure.md
        §15): never during a conversation, sleep or another screen, never the same milestone
        twice, at most once per half hour."""
        await asyncio.sleep(wait_s)  # the game's last save arrives right after it closes
        cur = await asyncio.to_thread(self.adventure.current)
        if cur["state"] != "ok" or self.controller.mode != "companion" or self.assistant.busy:
            return
        ack = acknowledgement(before, cur["summary"])
        line = self.acknowledger.take(cur["saveId"], ack)
        if line and ack is not None:
            await self.controller.set_expression(ACK_FACES[ack[0].split(":")[0]])
            await self.emit(ShowMessageEvent(text=line))

    # --- resting (docs/rest-mode.md) ---------------------------------------------------------

    def rest_blocked(self) -> str | None:
        """What keeps BMO from resting by himself now (None: nothing)."""
        if self.controller.mode not in ("companion", "music", "photos", "video"):
            return self.controller.mode  # game, settings (Wi-Fi), shutdown, already resting
        if self.video.playing:
            return "video"  # a paused or finished video does not hold BMO awake
        if self.assistant.state not in ("idle", "offline"):
            return "assistant"  # a conversation, a recording
        if self.camera.pending:
            return "camera"
        if self.backups.busy:
            return "backup"
        if self.power.busy:
            return "shutdown"
        if self.spotify_pairing.active:
            return "spotify_login"
        if self.network._busy is not None:
            return "network"
        return None

    async def start_rest(self, *, auto: bool = False) -> bool:
        """Rest now (asked, or ``auto`` after the inactivity time). From the settings, they
        close first: waking comes back to BMO's face, or to the music."""
        if auto and self.rest_blocked() is not None:
            return False
        if self.controller.state.overlay == "settings":
            await self.controller.close_overlay("settings")
        await self.assistant.sleep()
        if self.assistant.state != "sleeping":
            return False
        line = self.rest.enter_line(auto)
        if line:
            await self.emit(ShowMessageEvent(text=line))
        return True

    async def _rest_changed(self, resting: bool, state: str) -> None:
        """Entering rest dims the backlight (when allowed); leaving it restores it and, now
        and then, BMO says something (not when he woke up to listen)."""
        if resting == self._was_resting:
            return
        self._was_resting = resting
        if resting:
            # A video never plays behind a resting BMO, nor comes back when he wakes up
            # (however he fell asleep: by himself, asked, or the triangle held).
            await self.controller.close_overlay("video")
            await asyncio.to_thread(self.backlight.dim, self.settings.rest_dim_percent)
            return
        await asyncio.to_thread(self.backlight.restore)
        self.rest.activity()
        if state == "idle":
            await self.controller.set_expression(self.rest.wake_face(), hold_s=WAKE_FACE_S)
            line = self.rest.wake_line()
            if line:
                await self.emit(ShowMessageEvent(text=line))

    async def _watch_rest(self, every_s: float = 10.0) -> None:
        while True:
            await asyncio.sleep(every_s)
            try:
                if self.rest.due(self.rest_blocked()):
                    await self.start_rest(auto=True)
            except Exception:  # pragma: no cover - never let the watcher die
                log.debug("rest watch failed", exc_info=True)

    def _backup_busy(self) -> str | None:
        """What a restore must not run over (docs/backup.md)."""
        if self.controller.state.game_id is not None:
            return "game"
        if self.assistant.busy:
            return "conversation"
        if self.power.busy:
            return "shutdown"
        if self.camera.pending:
            return "camera"
        return None

    def _reset_photos(self) -> None:
        self.photos.store._photos = None

    async def _power_failed(self, action: PowerAction) -> None:
        verb = "desligar" if action == "poweroff" else "reiniciar"
        await self.controller.set_expression("worried")
        await self.emit(ShowMessageEvent(text=f"BMO não conseguiu {verb}. Ele continua acordado."))

    async def _pairing_status(self, status: PairingStatus, data: dict[str, Any]) -> None:
        await self.emit(
            SpotifyPairingEvent(
                status=status, url=data.get("url"), expires_in_s=data.get("expiresInS")
            )
        )
        if status == "connected":
            await self.controller.set_expression("starry")

    def _device_camera(self) -> Any:
        if self.settings.camera_source != "picamera2":
            return None
        from app.hardware.picamera import Picamera2Camera

        return Picamera2Camera()

    def start(self) -> None:
        self._loop = asyncio.get_running_loop()
        try:
            self.hardware.start(self._on_hardware_button)
        except Exception as exc:
            # The screen must still come up (touch, keyboard, dev API): fall back to the mock
            # and say why in the logs and in the diagnostics.
            log.error("hardware %s failed to start: %s", self.settings.hardware, exc)
            self.hardware_error = str(exc)[:300]
            self.hardware = MockHardware()
            self.hardware.start(self._on_hardware_button)
        if self.settings.ollama_enabled:
            self.local_models.start()
        self._spawn(self._watch_rest())
        if self.updates.enabled:
            self._spawn(self._watch_updates())
        if self.network.adapter == "nmcli":
            # Notice a network change made outside the settings (a router reboot, a move).
            self._spawn(self._watch_network())

    def _spawn(self, coro: Any) -> None:
        task = asyncio.create_task(coro)
        self._background.add(task)
        task.add_done_callback(self._background.discard)

    async def _watch_network(self, every_s: float = 20.0) -> None:
        while True:
            try:
                await self.network.status()
            except Exception:  # pragma: no cover - never let the watcher die
                log.debug("network watch failed", exc_info=True)
            await asyncio.sleep(every_s)

    # --- updates from GitHub (docs/updates.md) ---------------------------------------------

    async def _watch_updates(self, first_s: float = 60.0) -> None:
        """How the last update went (said once), then a look at GitHub on start and every few
        hours. A new version opens Configurações → Atualizar when BMO is free (on his face,
        nothing going on); while he is busy, it waits."""
        try:
            await self._announce_update()
        except asyncio.CancelledError:
            raise
        except Exception:  # pragma: no cover - the checks go on without the message
            log.exception("update announcement failed")
        try:
            await asyncio.sleep(first_s)  # the screen and the Wi-Fi come up first
            while True:
                await self.updates.check()
                deadline = time.monotonic() + self.settings.update_every_h * 3600
                while self.updates.should_offer() and time.monotonic() < deadline:
                    if await self._offer_update():
                        break
                    await asyncio.sleep(30)
                await asyncio.sleep(max(60.0, deadline - time.monotonic()))
        except asyncio.CancelledError:
            raise
        except Exception:  # pragma: no cover - never let the watcher die silently
            log.exception("update watcher stopped")

    async def _announce_update(self) -> None:
        # upgrade.sh restarts this backend before it finishes: wait for its last word.
        for _ in range(240):
            if not self.updates.installing():
                break
            await asyncio.sleep(5)
        line = self.updates.peek_announcement()
        if line is None:
            return
        # The kiosk reopens after the restart: say it once a screen is there to show it.
        for _ in range(120):
            if self.hub.client_count:
                break
            await asyncio.sleep(1)
        await asyncio.sleep(3)  # the face first, then the message
        if not self.hub.client_count:
            return  # nobody to tell: the next start tries again
        self.updates.take_announcement()
        done = "não conseguiu" not in line
        await self.controller.set_expression("starry" if done else "worried")
        await self.emit(ShowMessageEvent(text=line))

    async def _offer_update(self) -> bool:
        """Ask now if BMO is free: on his face, not talking, recording, backing up..."""
        if self.controller.mode != "companion" or self.rest_blocked() is not None:
            return False
        # Marked first: the settings screen asks GET /api/update as it opens, and starts on
        # the offer when it sees it.
        self.updates.mark_offered()
        if not await self.controller.open_overlay("settings"):
            self.updates.unmark_offered()
            return False
        log.info("update offered on the screen")
        return True

    async def stop(self) -> None:
        # A backup or restore under way finishes first (its own task, never cancelled here).
        try:
            await asyncio.wait_for(self.backups.wait_idle(), 300.0)
        except asyncio.TimeoutError:
            log.error("backup: still running at stop; an unfinished restore recovers on start")
        for task in list(self._background):
            task.cancel()
        self.controller.cancel_settle()
        await self.spotify_pairing.cancel()
        if self.video.account is not None:
            await self.video.account.aclose()  # a login waiting for her code
        await self.local_models.stop()
        await self.assistant.shutdown()
        self.hardware.stop()

    def hardware_info(self) -> dict[str, Any]:
        """The adapter really in use (``"mock"`` after a GPIO fallback), with what BMO_HARDWARE
        asked for and why it fell back (GET /api/device/buttons, /api/health)."""
        describe = getattr(self.hardware, "describe", None)
        info: dict[str, Any] = describe() if describe else {"adapter": "unknown"}
        return {"configured": self.settings.hardware, "error": self.hardware_error, **info}

    def _on_hardware_button(self, button: ButtonName, action: ButtonAction) -> None:
        # Hardware callbacks can come from any thread; hop onto the event loop.
        loop = self._loop
        if loop is None or loop.is_closed():
            return  # not started, or shutting down: nobody to deliver to
        coro = self._handle_hardware_button(button, action)
        try:
            future = asyncio.run_coroutine_threadsafe(coro, loop)
        except RuntimeError:  # the loop closed in between
            coro.close()
            return
        future.add_done_callback(_log_button_failure)

    async def _handle_hardware_button(self, button: ButtonName, action: ButtonAction) -> None:
        # Forward to screens first so games get input with minimal latency.
        await self.hub.broadcast(HardwareButtonEvent(button=button, action=action))
        await self.controller.handle_button(button, action)
