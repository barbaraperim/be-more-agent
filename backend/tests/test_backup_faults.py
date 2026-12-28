"""Backups and restores when things go wrong (docs/backup.md): a power cut or an error at every
step of the restore transaction, a recovery that is itself cut short, BMO starting again in the
middle, cancelled work, turning off during a backup, files that change or vanish under BMO,
a full card, and backups from older versions.

A "power cut" is ``PowerCut`` raised at a step: it is not an ``Exception``, so nothing rolls
back or cleans up, like a process that is gone; ``test_a_real_process_killed_mid_restore``
does it for real (a child process ends with ``os._exit`` at the step). After a cut, BMO
"starts again": a new ``BackupService`` on the same folders, as the runtime does at start.

The state after recovery must always be one of two: exactly the data from before, or exactly
the backup's data (``state`` compares every part), never a mix.
"""

from __future__ import annotations

import asyncio
import errno
import json
import multiprocessing
import os
import shutil
import threading
import zipfile
from pathlib import Path
from typing import Any

import pytest

from app.backup import archive, journal
from app.backup.archive import BackupError
from app.backup.service import BackupService
from app.power.adapter import SimulatedPower
from app.power.coordinator import PowerService, Step
from app.saves.store import SaveFileStore
from tests.test_backup import PNG, Env, fix_manifest, make_backup, restore, rewrite, run, save


class PowerCut(BaseException):
    """BMO stops right here: no rollback, no cleanup."""


# Every step of the transaction, in order (journal.py).
APPLY = [
    "journal",
    "db:kept",
    "db",
    "prefs:kept",
    "prefs",
    "game:kept",
    "game",
    "photos:kept",
    "photos",
]
AFTER_COMMIT = ["committed", "clean:db", "clean:prefs", "clean:game", "clean:photos", "done"]
UNDO = ["undo:photos", "undo:game", "undo:prefs", "undo:db", "undone"]
FINISH = ["clean:db", "clean:prefs", "clean:game", "clean:photos"]


def two_cards(tmp: Path) -> tuple[Env, Env, str]:
    """``a``'s backup on a USB drive plugged into ``b``; every part differs between them."""
    a = Env(tmp, "a")
    (a.dirs.game / "acknowledged.json").write_text('{"s1": ["lich"]}')
    (a.dirs.assistant / "preferences.json").write_text('{"restAfterMin": 30}')
    path = make_backup(a, "usb:PENDRIVE")

    b = Env(tmp, "b")
    g, p = b.dirs.game, b.dirs.photos
    (g / "slots" / "main" / "save.json").write_text(save(name="Outro"))
    (g / "slots" / "extra").mkdir()
    (g / "slots" / "extra" / "save.json").write_text(save(version=2))
    (g / "settings.json").write_text('{"volume": 9}')
    (g / "active-slot.json").write_text('{"slot": "extra"}')
    (b.dirs.assistant / "preferences.json").write_text('{"restAfterMin": 5}')
    for f in p.iterdir():
        f.unlink()
    pid = "20261224-090000-beef"
    (p / f"{pid}.png").write_bytes(PNG + b"other")
    (p / f"{pid}.thumb.jpg").write_bytes(b"\xff\xd8other")
    (p / "index.json").write_text(json.dumps([{"id": pid, "mime": "image/png"}]))
    b.memory.clear()
    b.memory.add("outra coisa", "outro")
    shutil.copytree(a.usb / "PENDRIVE" / "BMO-backups", b.usb / "PENDRIVE" / "BMO-backups")
    return a, b, f"usb:PENDRIVE/{path.name}"


def state(env: Env) -> dict[str, Any]:
    """Everything a restore touches (and a credential it must not), as plain values."""

    def text(path: Path) -> str | None:
        return path.read_text() if path.exists() else None

    g, p, a = env.dirs.game, env.dirs.photos, env.dirs.assistant
    slots = g / "slots"
    return {
        "saves": {d.name: text(d / "save.json") for d in sorted(slots.iterdir())}
        if slots.exists()
        else None,
        "settings": text(g / "settings.json"),
        "activeSlot": text(g / "active-slot.json"),
        "acknowledged": text(g / "acknowledged.json"),
        "photos": sorted(f.name for f in p.iterdir()) if p.exists() else None,
        "photoIndex": text(p / "index.json"),
        "memories": sorted(m["content"] for m in env.memory.list()),
        "preferences": text(a / "preferences.json"),
        "spotify": text(a / "spotify.json"),
    }


def leftovers(env: Env) -> list[str]:
    found: list[str] = []
    for folder in {env.dirs.game.parent, env.dirs.photos.parent, env.dirs.assistant, env.backups}:
        if folder.exists():
            found += [
                p.name
                for p in folder.iterdir()
                if p.name.startswith((".restore-", ".bmo-snapshot-", ".bmo-backup-"))
            ]
    return sorted(found)


def stop_at(monkeypatch: pytest.MonkeyPatch, point: str, error: BaseException) -> None:
    def reached(where: str) -> None:
        if where == point:
            raise error

    monkeypatch.setattr(journal, "reached", reached)


def go_on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(journal, "reached", lambda where: None)


def start_again(env: Env) -> BackupService:
    """BMO starts again on the same card (what the runtime builds at start)."""
    return BackupService(
        env.dirs,
        env.backups,
        db=lambda: env.db,
        locks=env.svc._locks,
        usb_roots=[env.usb],
        require_mount=False,
    )


def cut_restore(env: Env, backup: str, monkeypatch: pytest.MonkeyPatch, point: str) -> None:
    prep = run(env.svc.prepare(backup))
    assert prep["ok"], prep
    stop_at(monkeypatch, point, PowerCut())
    with pytest.raises(PowerCut):
        run(env.svc.confirm(prep["token"]))
    go_on(monkeypatch)


# --- a power cut at every step ----------------------------------------------------------------


@pytest.mark.parametrize("point", APPLY)
def test_a_power_cut_before_the_commit_brings_everything_back(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, point: str
) -> None:
    _, b, backup = two_cards(tmp_path)
    before = state(b)
    cut_restore(b, backup, monkeypatch, point)
    assert journal.pending(b.backups)  # the journal outlived the cut

    again = start_again(b)
    assert again.recover_on_start() is True
    assert state(b) == before
    assert leftovers(b) == []
    assert again.status()["last"] == {"action": "restore", "ok": False, "error": "restore_failed"}
    assert again.status()["restoreId"] is None
    assert list(b.backups.glob("bmo-antes-de-restaurar-*.zip"))  # the safety copy stays


@pytest.mark.parametrize("point", AFTER_COMMIT)
def test_a_power_cut_after_the_commit_completes_the_restore(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, point: str
) -> None:
    a, b, backup = two_cards(tmp_path)
    restored = state(a)
    cut_restore(b, backup, monkeypatch, point)

    again = start_again(b)
    assert again.recover_on_start() is (point != "done")
    assert state(b) == restored
    assert leftovers(b) == []
    status = again.status()
    assert isinstance(status["restoreId"], str)
    if point != "done":
        assert status["last"] == {"action": "restore", "id": status["restoreId"], "ok": True}


@pytest.mark.parametrize(
    "point,restored", [("db", False), ("prefs", False), ("game:kept", False), ("committed", True)]
)
def test_a_real_process_killed_mid_restore(tmp_path: Path, point: str, restored: bool) -> None:
    a, b, backup = two_cards(tmp_path)
    before, after = state(b), state(a)
    prep = run(b.svc.prepare(backup))

    def bmo() -> None:  # the child process: killed at ``point``, nothing runs after it
        journal.reached = lambda where: os._exit(17) if where == point else None  # type: ignore[assignment]
        asyncio.run(b.svc.confirm(prep["token"]))
        os._exit(0)

    proc = multiprocessing.get_context("fork").Process(target=bmo)
    proc.start()
    proc.join(60)
    assert proc.exitcode == 17

    again = start_again(b)
    assert again.recover_on_start() is True
    assert state(b) == (after if restored else before)
    assert leftovers(b) == []


@pytest.mark.parametrize("point,restored", [("prefs", False), ("game", False), ("done", True)])
def test_preferences_that_did_not_exist_before(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, point: str, restored: bool
) -> None:
    a, b, backup = two_cards(tmp_path)
    (b.dirs.assistant / "preferences.json").unlink()
    before, after = state(b), state(a)
    cut_restore(b, backup, monkeypatch, point)
    start_again(b).recover_on_start()
    assert state(b) == (after if restored else before)
    assert leftovers(b) == []


def test_the_live_database_keeps_working_through_a_rollback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, b, backup = two_cards(tmp_path)
    cut_restore(b, backup, monkeypatch, "db")  # the memories were already replaced
    assert sorted(m["content"] for m in b.memory.list()) == ["Babi gosta de trens"]
    start_again(b).recover_on_start()
    assert [m["content"] for m in b.memory.list()] == ["outra coisa"]
    b.memory.add("depois", "outro")  # same connection, still writable
    assert sorted(m["content"] for m in b.memory.list()) == ["depois", "outra coisa"]


# --- an error (not a cut) at every step -------------------------------------------------------


@pytest.mark.parametrize("point", APPLY)
def test_an_error_while_applying_puts_everything_back_at_once(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, point: str
) -> None:
    _, b, backup = two_cards(tmp_path)
    before = state(b)
    stop_at(monkeypatch, point, OSError(errno.EIO, "card"))
    assert restore(b, backup) == {"ok": False, "error": "restore_failed"}
    assert state(b) == before
    assert leftovers(b) == [] and not journal.pending(b.backups)
    assert b.svc.status()["phase"] == "idle"
    go_on(monkeypatch)
    assert restore(b, backup)["ok"]  # and it can be tried again


@pytest.mark.parametrize("point", ["committed", *FINISH])
def test_an_error_after_the_commit_keeps_the_restore(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, point: str
) -> None:
    a, b, backup = two_cards(tmp_path)
    restored = state(a)
    stop_at(monkeypatch, point, OSError(errno.EIO, "card"))
    res = restore(b, backup)
    assert res["ok"] is True and res["restoreId"] == b.svc.status()["restoreId"]
    assert state(b) == restored
    go_on(monkeypatch)
    start_again(b).recover_on_start()  # what was left is cleaned on the next start
    assert state(b) == restored and leftovers(b) == []


# --- recovery cut short, then resumed ---------------------------------------------------------


@pytest.mark.parametrize(
    "cut,recovery_cut",
    [("game", step) for step in UNDO] + [("committed", step) for step in FINISH],
)
def test_an_interrupted_recovery_continues_on_the_next_start(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, cut: str, recovery_cut: str
) -> None:
    a, b, backup = two_cards(tmp_path)
    before, after = state(b), state(a)
    cut_restore(b, backup, monkeypatch, cut)

    stop_at(monkeypatch, recovery_cut, PowerCut())
    with pytest.raises(PowerCut):
        start_again(b).recover_on_start()
    go_on(monkeypatch)

    third = start_again(b)
    third.recover_on_start()
    assert state(b) == (after if cut == "committed" else before)
    assert leftovers(b) == [] and not journal.pending(b.backups)
    assert third.recover_on_start() is False  # nothing left to do


def test_an_unreadable_journal_still_puts_the_kept_parts_back(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, b, backup = two_cards(tmp_path)
    before = state(b)
    cut_restore(b, backup, monkeypatch, "photos:kept")  # every part already swapped or aside
    (b.backups / journal.JOURNAL).write_text("{garbage")
    start_again(b).recover_on_start()
    assert state(b) == before and leftovers(b) == []


def test_bmo_starting_again_mid_restore_comes_back_consistent(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The real runtime, started on a card where a restore was cut short."""
    from tests.test_api import make_client

    _, b, backup = two_cards(tmp_path)
    before = state(b)
    cut_restore(b, backup, monkeypatch, "prefs")
    with make_client(
        env="development",
        save_dir=b.dirs.game,
        photos_dir=b.dirs.photos,
        assistant_data_dir=b.dirs.assistant,
        backup_dir=b.backups,
        backup_usb_roots=[str(b.usb)],
    ) as client:
        rt: Any = client.app.state.runtime  # type: ignore[attr-defined]
        assert state(b) == before and leftovers(b) == []
        assert sorted(m["content"] for m in rt.memory.list()) == ["outra coisa"]
        status = client.get("/api/data/status", headers={"X-BMO-Local": "1"}).json()
        assert status["phase"] == "idle"
        assert status["last"] == {"action": "restore", "ok": False, "error": "restore_failed"}


def test_operations_wait_for_a_restore_that_cannot_be_finished_yet(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = Env(tmp_path)
    env.backups.mkdir()
    (env.backups / journal.JOURNAL).write_text(json.dumps({"state": "applying", "items": []}))

    def refuses(*_a: Any, **_k: Any) -> None:
        raise OSError(errno.EIO, "card")

    monkeypatch.setattr(journal, "recover", refuses)
    svc = start_again(env)
    assert svc.recover_on_start() is True and svc.needs_recovery
    assert run(svc.create("internal")) == {"ok": False, "error": "recovering"}
    assert not list(env.backups.glob("*.zip"))
    monkeypatch.undo()
    assert run(svc.create("internal"))["ok"]  # finished first, then the backup
    assert not svc.needs_recovery


# --- cancelling ---------------------------------------------------------------------------------


class Gate:
    """Holds a worker thread at one call until released."""

    def __init__(self) -> None:
        self.started = threading.Event()
        self.release = threading.Event()
        self.seen: dict[str, Path] = {}

    def wrap(self, real: Any, remember: str = "") -> Any:
        def held(*args: Any, **kwargs: Any) -> Any:
            if remember:
                self.seen[remember] = Path(args[1]).parent.parent
            self.started.set()
            assert self.release.wait(10)
            return real(*args, **kwargs)

        return held

    async def wait_started(self) -> None:
        assert await asyncio.to_thread(self.started.wait, 10)


def test_cancelling_the_request_does_not_stop_a_backup(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = Env(tmp_path)
    gate = Gate()
    monkeypatch.setattr(archive, "snapshot_sqlite", gate.wrap(archive.snapshot_sqlite, "still"))

    async def main() -> dict[str, Any]:
        request = asyncio.create_task(env.svc.create("internal"))
        await gate.wait_started()
        request.cancel()  # the screen went away
        with pytest.raises(asyncio.CancelledError):
            await request
        job = env.svc.status()["job"]
        assert env.svc.busy and job["action"] == "create"
        assert await env.svc.create("internal") == {"ok": False, "error": "busy"}
        assert (await env.svc.prepare("internal/bmo-backup-20261201-101010.zip"))["error"] == "busy"
        assert gate.seen["still"].exists()  # nothing removed under the thread
        gate.release.set()
        await env.svc.wait_idle()
        status = env.svc.status()
        assert status["last"]["id"] == job["id"]  # a screen that reloaded finds the result
        return status

    status = run(main())
    assert status["phase"] == "idle" and status["last"]["ok"] is True
    [made] = env.backups.glob("bmo-backup-*.zip")
    archive.verify(made)
    assert not gate.seen["still"].exists() and leftovers(env) == []


def test_a_cancelled_backup_task_still_waits_for_its_thread(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = Env(tmp_path)
    gate = Gate()
    monkeypatch.setattr(archive, "snapshot_sqlite", gate.wrap(archive.snapshot_sqlite, "still"))

    async def main() -> None:
        request = asyncio.create_task(env.svc.create("internal"))
        await gate.wait_started()
        job = env.svc._task
        assert job is not None
        job.cancel()  # the service torn down
        await asyncio.sleep(0.05)
        assert not job.done() and env.svc.busy  # the thread still works
        assert gate.seen["still"].exists()
        assert await env.svc.create("internal") == {"ok": False, "error": "busy"}
        gate.release.set()
        with pytest.raises(asyncio.CancelledError):
            await request
        await env.svc.wait_idle()
        assert job.cancelled()

    run(main())
    assert env.svc.status()["phase"] == "idle"
    assert env.svc.last is not None and env.svc.last["error"] == "cancelled"
    assert leftovers(env) == []  # the thread removed its own temp files when it ended


def test_cancelling_the_request_does_not_stop_a_restore(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    a, b, backup = two_cards(tmp_path)
    restored = state(a)
    gate = Gate()
    monkeypatch.setattr(archive, "extract", gate.wrap(archive.extract))

    async def main() -> dict[str, Any]:
        prep = await b.svc.prepare(backup)
        request = asyncio.create_task(b.svc.confirm(prep["token"]))
        await gate.wait_started()
        request.cancel()
        with pytest.raises(asyncio.CancelledError):
            await request
        assert b.svc.status()["phase"] == "restoring"
        assert (await b.svc.create("internal"))["error"] == "busy"
        assert journal.parts(b.dirs)["game"].new.exists()  # the staging stays under the thread
        gate.release.set()
        await b.svc.wait_idle()
        return b.svc.status()

    status = run(main())
    assert status["last"]["ok"] is True and status["restoreId"] == status["last"]["id"]
    assert state(b) == restored and leftovers(b) == []


def test_a_cancelled_restore_task_changes_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, b, backup = two_cards(tmp_path)
    before = state(b)
    gate = Gate()
    monkeypatch.setattr(archive, "extract", gate.wrap(archive.extract))

    async def main() -> None:
        prep = await b.svc.prepare(backup)
        request = asyncio.create_task(b.svc.confirm(prep["token"]))
        await gate.wait_started()
        job = b.svc._task
        assert job is not None
        job.cancel()
        await asyncio.sleep(0.05)
        assert not job.done() and journal.parts(b.dirs)["photos"].new.exists()
        gate.release.set()
        with pytest.raises(asyncio.CancelledError):
            await request
        await b.svc.wait_idle()

    run(main())
    assert state(b) == before and leftovers(b) == []
    assert b.svc.status()["phase"] == "idle"
    assert b.svc.last is not None and b.svc.last["error"] == "cancelled"


# --- turning off during a backup --------------------------------------------------------------


class Watched(SimulatedPower):
    def __init__(self, svc: BackupService) -> None:
        super().__init__()
        self.svc = svc
        self.busy_when_called: list[bool] = []

    async def run(self, action: Any) -> None:
        self.busy_when_called.append(self.svc.busy)
        await super().run(action)


def turning_off(env: Env, wait_s: float) -> tuple[PowerService, Watched]:
    adapter = Watched(env.svc)
    blocked: list[bool] = []

    async def set_shutting_down(value: bool) -> None:
        blocked.append(value)

    power = PowerService(
        adapter,
        lambda action: [Step("backup", env.svc.wait_idle, wait_s, critical=True)],
        set_shutting_down=set_shutting_down,
        simulated_wake_s=3600,
    )
    env.svc._stopping = lambda: power.busy
    return power, adapter


def test_turning_off_waits_for_the_backup_under_way(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = Env(tmp_path)
    gate = Gate()
    monkeypatch.setattr(archive, "snapshot_sqlite", gate.wrap(archive.snapshot_sqlite))
    power, adapter = turning_off(env, 600.0)

    async def main() -> tuple[dict[str, Any], dict[str, Any]]:
        backup = asyncio.create_task(env.svc.create("internal"))
        await gate.wait_started()
        shutdown = asyncio.create_task(power.confirm(power.request("poweroff")["token"]))
        await asyncio.sleep(0.1)
        assert power.step == "backup" and adapter.busy_when_called == []  # still waiting
        refused = await env.svc.create("usb:PENDRIVE")
        assert refused == {"ok": False, "error": "busy", "reason": "shutdown"}
        gate.release.set()
        return await backup, await shutdown

    made, off = run(main())
    assert made["ok"] is True and off["ok"] is True
    assert adapter.busy_when_called == [False]  # the power went only after the backup ended
    archive.verify(env.backups / made["name"])


def test_a_backup_longer_than_the_wait_keeps_bmo_on(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = Env(tmp_path)
    gate = Gate()
    monkeypatch.setattr(archive, "snapshot_sqlite", gate.wrap(archive.snapshot_sqlite))
    power, adapter = turning_off(env, 0.1)

    async def main() -> tuple[dict[str, Any], dict[str, Any]]:
        backup = asyncio.create_task(env.svc.create("internal"))
        await gate.wait_started()
        off = await power.confirm(power.request("poweroff")["token"])
        gate.release.set()
        return await backup, off

    made, off = run(main())
    assert off["ok"] is False and off["error"] == "backup_failed"  # never cut, BMO stays on
    assert adapter.busy_when_called == []
    assert made["ok"] is True


def test_the_runtime_waits_for_backups_before_turning_off(tmp_path: Path) -> None:
    from tests.test_api import make_client

    with make_client(env="development", save_dir=tmp_path / "game") as client:
        rt: Any = client.app.state.runtime  # type: ignore[attr-defined]
        step = next(s for s in rt._shutdown_steps("poweroff") if s.name == "backup")
        assert step.critical and step.timeout_s >= 600
        assert rt.backups._stopping() is False


# --- files that change or vanish; a full card --------------------------------------------------


def test_a_backup_removed_before_the_confirmation(tmp_path: Path) -> None:
    _, b, backup = two_cards(tmp_path)
    before = state(b)
    prep = run(b.svc.prepare(backup))
    shutil.rmtree(b.usb / "PENDRIVE")  # the drive was pulled out
    assert run(b.svc.confirm(prep["token"])) == {"ok": False, "error": "not_found"}
    assert state(b) == before and leftovers(b) == []
    assert not list(b.backups.glob("bmo-antes-de-restaurar-*"))  # nothing even started


def test_a_backup_replaced_before_the_confirmation(tmp_path: Path) -> None:
    _, b, backup = two_cards(tmp_path)
    before = state(b)
    prep = run(b.svc.prepare(backup))
    other = make_backup(b)  # another valid backup, under the confirmed name
    shutil.copy(other, b.usb / "PENDRIVE" / "BMO-backups" / backup.split("/")[1])
    assert run(b.svc.confirm(prep["token"])) == {"ok": False, "error": "changed"}
    assert state(b) == before and leftovers(b) == []


@pytest.mark.parametrize("how", ["replaced", "truncated", "removed"])
def test_a_backup_changing_during_the_extraction(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, how: str
) -> None:
    _, b, backup = two_cards(tmp_path)
    before = state(b)
    zip_path = b.usb / "PENDRIVE" / "BMO-backups" / backup.split("/")[1]
    other = make_backup(b)
    real = archive.extract

    def meddle(path: Path, *args: Any, **kwargs: Any) -> None:
        if how == "replaced":
            shutil.copy(other, path)
        elif how == "truncated":
            path.write_bytes(path.read_bytes()[: path.stat().st_size // 2])
        else:
            path.unlink()
        real(path, *args, **kwargs)

    monkeypatch.setattr(archive, "extract", meddle)
    res = restore(b, backup)
    assert res == {"ok": False, "error": "not_found" if how == "removed" else "changed"}
    assert zip_path.exists() is (how != "removed")
    assert state(b) == before and leftovers(b) == []


def test_extraction_needs_every_listed_file(tmp_path: Path) -> None:
    env = Env(tmp_path)
    path = make_backup(env)
    manifest = archive.verify(path)
    rewrite(path, lambda e: e.pop("photos/index.json"))  # the manifest still lists it
    with pytest.raises(BackupError) as exc:
        archive.extract(path, lambda n: tmp_path / "x" / n, manifest)
    assert exc.value.code == "changed"


def test_a_full_card_during_the_extraction_changes_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, b, backup = two_cards(tmp_path)
    before = state(b)
    real = archive.extract

    def full(path: Path, target: Any, manifest: Any, **kwargs: Any) -> None:
        count = [0]

        def tight(name: str) -> Path:
            count[0] += 1
            if count[0] == 3:
                raise OSError(errno.ENOSPC, "No space left on device")
            return target(name)

        real(path, tight, manifest, **kwargs)

    monkeypatch.setattr(archive, "extract", full)
    assert restore(b, backup) == {"ok": False, "error": "no_space"}
    assert state(b) == before and leftovers(b) == []


def test_a_full_card_during_a_backup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    env = Env(tmp_path)
    real = archive._entry
    count = [0]

    def entry(name: str, stamp: Any) -> zipfile.ZipInfo:
        count[0] += 1
        if count[0] == 3:
            raise OSError(errno.ENOSPC, "No space left on device")
        return real(name, stamp)

    monkeypatch.setattr(archive, "_entry", entry)
    assert run(env.svc.create("internal")) == {"ok": False, "error": "no_space"}
    assert not list(env.backups.glob("*.zip")) and leftovers(env) == []


def test_the_usb_drive_pulled_out_during_a_backup(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = Env(tmp_path)
    gate = Gate()
    monkeypatch.setattr(archive, "snapshot_sqlite", gate.wrap(archive.snapshot_sqlite))

    async def main() -> dict[str, Any]:
        backup = asyncio.create_task(env.svc.create("usb:PENDRIVE"))
        await gate.wait_started()
        shutil.rmtree(env.usb / "PENDRIVE")  # gone, with the folder BMO writes into
        gate.release.set()
        return await backup

    assert run(main()) == {"ok": False, "error": "write_failed"}
    assert leftovers(env) == [] and env.svc.status()["phase"] == "idle"
    (env.usb / "PENDRIVE").mkdir()  # plugged in again
    assert run(env.svc.create("usb:PENDRIVE"))["ok"]


def test_a_drive_that_fails_while_listing(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    env = Env(tmp_path)
    make_backup(env, "usb:PENDRIVE")
    real = Path.stat

    def failing(self: Path, *args: Any, **kwargs: Any) -> os.stat_result:
        if "PENDRIVE" in str(self) and self.suffix == ".zip":
            raise OSError(errno.EIO, "I/O error")
        return real(self, *args, **kwargs)

    monkeypatch.setattr(Path, "stat", failing)
    assert env.svc.list_backups() == []  # skipped, not a crash


# --- the manifest's shape -----------------------------------------------------------------------


def edit_manifest(path: Path, change: Any) -> None:
    def edit(e: dict[str, bytes]) -> None:
        m = json.loads(e["manifest.json"])
        change(m)
        e["manifest.json"] = json.dumps(m).encode()

    rewrite(path, edit)


def _dup(m: dict[str, Any]) -> None:
    m["files"].append(dict(m["files"][0]))
    m["totalBytes"] += m["files"][0]["size"]


@pytest.mark.parametrize(
    "change",
    [
        _dup,  # the same file listed twice
        lambda m: m["files"][0].update(size=str(m["files"][0]["size"])),
        lambda m: m["files"][0].update(size=True),
        lambda m: m["files"][0].update(size=-1),
        lambda m: m["files"][0].update(sha256="not-a-checksum"),
        lambda m: m["files"][0].update(path=5),
        lambda m: m["files"].append("game/settings.json"),
        lambda m: m.update(totalBytes=m["totalBytes"] + 1),  # declared ≠ actual
        lambda m: m.update(totalBytes=str(m["totalBytes"])),
        lambda m: m.update(schemas=[]),
        lambda m: m["schemas"].update(saves={"main": "3"}),
        lambda m: m["schemas"].update(assistantDb="2"),
        lambda m: m.update(createdAt=5),
        lambda m: m.update(format="1"),
    ],
)
def test_manifests_with_an_invalid_shape_are_refused(tmp_path: Path, change: Any) -> None:
    env = Env(tmp_path)
    path = make_backup(env)
    edit_manifest(path, change)
    with pytest.raises(BackupError, match="bad_manifest"):
        archive.verify(path)


def test_a_size_that_does_not_match_the_file(tmp_path: Path) -> None:
    env = Env(tmp_path)
    path = make_backup(env)

    def bigger(m: dict[str, Any]) -> None:
        m["files"][0]["size"] += 1
        m["totalBytes"] += 1

    edit_manifest(path, bigger)
    with pytest.raises(BackupError, match="corrupt"):
        archive.verify(path)


def test_encrypted_entries_are_refused(tmp_path: Path) -> None:
    env = Env(tmp_path)
    path = make_backup(env)
    # Python's zipfile never writes the "encrypted" flag: set it in the headers' bytes.
    data, name = bytearray(path.read_bytes()), b"game/settings.json"
    for signature, name_at, flags_at in ((b"PK\x03\x04", 30, 6), (b"PK\x01\x02", 46, 8)):
        i = data.find(signature)
        while i >= 0:
            if data[i + name_at : i + name_at + len(name)] == name:
                data[i + flags_at] |= 0x1
            i = data.find(signature, i + 1)
    path.write_bytes(bytes(data))
    with pytest.raises(BackupError, match="unexpected_file"):
        archive.verify(path)


# --- older backups --------------------------------------------------------------------------------


def test_older_saves_and_an_older_manifest_restore_as_they_are(tmp_path: Path) -> None:
    env = Env(tmp_path)
    path = make_backup(env)
    early = json.dumps({"version": 1, "player": "Babi"})  # an early save, before ``meta``

    def older(e: dict[str, bytes]) -> None:
        e["game/slots/main/save.json"] = early.encode()
        fix_manifest(e)
        m = json.loads(e["manifest.json"])
        for key in ("schemas", "totalBytes", "app", "createdAt"):
            m.pop(key, None)
        e["manifest.json"] = json.dumps(m).encode()

    rewrite(path, older)
    prep = run(env.svc.prepare(f"internal/{path.name}"))
    assert prep["ok"] and prep["backup"]["createdAt"] is None
    (env.dirs.game / "slots" / "main" / "save.json").write_text(save(name="Atual"))
    assert run(env.svc.confirm(prep["token"]))["ok"]
    # Byte for byte: the game migrates an older save when it opens it (docs/save-system.md).
    assert (env.dirs.game / "slots" / "main" / "save.json").read_text() == early
    # ...and its next, migrated save is accepted over it.
    store = SaveFileStore(env.dirs.game)
    out = store.write("main", {"version": 3, "meta": {"saveId": "s9", "revision": 1}})
    assert out["revision"] == 1
