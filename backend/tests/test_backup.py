"""Backups and restores (docs/backup.md): the archive, its checks, the coordinated restore."""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import shutil
import stat
import threading
import zipfile
from collections import namedtuple
from pathlib import Path
from typing import Any

import pytest

from app.assistant.db import open_db
from app.assistant.memory import MemoryStore
from app.backup import archive
from app.backup.archive import BackupError, DataDirs
from app.backup.service import BackupService, Locks
from app.photos import PhotoStore

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + b"\x00\x00\x00\x10\x00\x00\x00\x10" + b"x" * 64


def run(coro: Any) -> Any:
    return asyncio.run(coro)


def save(version: int = 3, name: str = "Babi") -> str:
    return json.dumps({"version": version, "saveId": "s1", "revision": 4, "player": name})


class Env:
    """A fake BMO data folder with one of everything (and the things that must stay out)."""

    def __init__(self, tmp: Path, name: str = "here") -> None:
        base = tmp / name
        self.dirs = DataDirs(base / "game", base / "photos", base / "assistant")
        g = self.dirs.game
        (g / "slots" / "main").mkdir(parents=True)
        (g / "slots" / "main" / "save.json").write_text(save())
        (g / "slots" / "main" / "backup-1.json").write_text(save())  # history: not included
        (g / "slots" / "main" / "corrupted").mkdir()
        (g / "settings.json").write_text('{"volume": 3}')
        (g / "active-slot.json").write_text('{"slot": "main"}')
        p = self.dirs.photos
        p.mkdir(parents=True)
        (p / "20261201-101010-abcd.png").write_bytes(PNG)
        (p / "20261201-101010-abcd.thumb.jpg").write_bytes(b"\xff\xd8thumb")
        (p / "index.json").write_text(
            json.dumps(
                [
                    {
                        "id": "20261201-101010-abcd",
                        "mime": "image/png",
                        "createdAt": "2026-12-01T10:10:10Z",
                        "width": 16,
                        "height": 16,
                        "size": len(PNG),
                    }
                ]
            )
        )
        a = self.dirs.assistant
        a.mkdir(parents=True)
        (a / "spotify.json").write_text('{"refresh_token": "SECRET-SPOTIFY"}')
        (a / "web_search.json").write_text('{"key": "SECRET-SEARCH"}')
        (a / "usage.json").write_text("{}")
        (base / ".env").write_text("GEMINI_API_KEY=SECRET-KEY")
        self.db = open_db(self.dirs.db)
        self.memory = MemoryStore(self.db)
        self.memory.add("Babi gosta de trens", "preferencia")
        self.backups = base / "backups"
        self.usb = tmp / f"media-{name}"
        (self.usb / "PENDRIVE").mkdir(parents=True)
        self.saves_lock = threading.Lock()
        self.photos = PhotoStore(p)
        self.busy: str | None = None
        self.svc = BackupService(
            self.dirs,
            self.backups,
            db=lambda: self.db,
            locks=Locks(self.saves_lock, self.photos._lock, self._reset),
            busy_reason=lambda: self.busy,
            usb_roots=[self.usb],
            require_mount=False,
        )

    def _reset(self) -> None:
        self.photos._photos = None


@pytest.fixture
def env(tmp_path: Path) -> Env:
    return Env(tmp_path)


def make_backup(env: Env, dest: str = "internal") -> Path:
    res = run(env.svc.create(dest))
    assert res["ok"], res
    folder = env.backups if dest == "internal" else env.usb / "PENDRIVE" / "BMO-backups"
    return folder / res["name"]


def restore(env: Env, backup_id: str) -> dict[str, Any]:
    prep = run(env.svc.prepare(backup_id))
    if not prep["ok"]:
        return prep
    return run(env.svc.confirm(prep["token"]))


def rewrite(path: Path, edit: Any) -> None:
    """Rebuild a backup with ``edit(entries: dict[name, bytes])`` applied."""
    with zipfile.ZipFile(path) as zf:
        entries = {n: zf.read(n) for n in zf.namelist()}
    edit(entries)
    with zipfile.ZipFile(path, "w") as zf:
        for n, data in entries.items():
            zf.writestr(n, data)


def fix_manifest(entries: dict[str, bytes]) -> None:
    m = json.loads(entries["manifest.json"])
    m["files"] = [
        {"path": n, "size": len(d), "sha256": hashlib.sha256(d).hexdigest()}
        for n, d in entries.items()
        if n != "manifest.json"
    ]
    m["totalBytes"] = sum(f["size"] for f in m["files"])  # a consistent manifest
    entries["manifest.json"] = json.dumps(m).encode()


# --- creating ---------------------------------------------------------------------------------


def test_backup_holds_the_data_and_a_manifest(env: Env) -> None:
    path = make_backup(env)
    assert path.name.startswith("bmo-backup-")
    manifest = archive.verify(path)
    names = {e["path"] for e in manifest["files"]}
    assert names == {
        "game/slots/main/save.json",
        "game/settings.json",
        "game/active-slot.json",
        "photos/index.json",
        "photos/20261201-101010-abcd.png",
        "photos/20261201-101010-abcd.thumb.jpg",
        "assistant/assistant.db",
    }
    assert manifest["format"] == 1
    assert manifest["encrypted"] is False
    assert manifest["schemas"] == {"assistantDb": 2, "saves": {"main": 3}}
    assert manifest["createdAt"].endswith("Z")
    assert "protocol" in manifest["app"]
    for e in manifest["files"]:
        assert len(e["sha256"]) == 64 and e["size"] > 0


def test_backup_never_holds_credentials_or_history(env: Env) -> None:
    path = make_backup(env)
    blob = path.read_bytes()
    with zipfile.ZipFile(path) as zf:
        names = zf.namelist()
        contents = b"".join(zf.read(n) for n in names)
    for secret in (b"SECRET-SPOTIFY", b"SECRET-SEARCH", b"SECRET-KEY"):
        assert secret not in blob and secret not in contents
    assert not any(
        n.endswith(("spotify.json", "web_search.json", "usage.json", ".env", "backup-1.json"))
        for n in names
    )
    assert not any("corrupted" in n or "node_modules" in n or "dist" in n for n in names)


def test_backup_copies_the_live_database_consistently(env: Env) -> None:
    env.memory.add("Luís desenhou um mapa", "outro")  # in the WAL, not yet merged
    path = make_backup(env)
    out = env.backups.parent / "check.db"
    with zipfile.ZipFile(path) as zf:
        out.write_bytes(zf.read("assistant/assistant.db"))
    import sqlite3

    rows = sqlite3.connect(out).execute("SELECT content FROM memories").fetchall()
    assert sorted(r[0] for r in rows) == ["Babi gosta de trens", "Luís desenhou um mapa"]


def test_backup_to_a_usb_drive(env: Env) -> None:
    ids = [d.id for d in env.svc.all_destinations()]
    assert ids == ["internal", "usb:PENDRIVE"]
    path = make_backup(env, "usb:PENDRIVE")
    assert path.parent == env.usb / "PENDRIVE" / "BMO-backups"
    listed = {b["id"] for b in env.svc.list_backups()}
    assert f"usb:PENDRIVE/{path.name}" in listed


def test_unknown_destination_is_refused(env: Env) -> None:
    for dest in ("usb:../../etc", "/tmp", "usb:NOPE", "internal/../x"):
        assert run(env.svc.create(dest)) == {"ok": False, "error": "no_destination"}


def test_no_space_leaves_no_file(env: Env, monkeypatch: pytest.MonkeyPatch) -> None:
    Usage = namedtuple("Usage", "total used free")
    monkeypatch.setattr(archive.shutil, "disk_usage", lambda _: Usage(10, 10, 1000))
    assert run(env.svc.create("internal")) == {"ok": False, "error": "no_space"}
    assert not any(env.backups.glob("*.zip")) and not any(env.backups.glob("*.tmp"))


def test_interrupted_backup_leaves_no_half_file(env: Env, monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(_path: Path) -> None:
        raise OSError("card removed")

    monkeypatch.setattr(archive, "_fsync_file", boom)
    assert run(env.svc.create("internal")) == {"ok": False, "error": "write_failed"}
    assert list(env.backups.iterdir()) == []
    assert env.svc.status()["phase"] == "idle"


def test_internal_backups_are_pruned(env: Env, monkeypatch: pytest.MonkeyPatch) -> None:
    env.svc.keep_internal = 2
    names = []
    for i in range(4):
        path = make_backup(env)
        os.utime(path, (1000 + i, 1000 + i))
        names.append(path.name)
    left = sorted(p.name for p in env.backups.glob("*.zip"))
    assert len(left) == 2


# --- checking a backup (nothing changes) --------------------------------------------------------


def test_corrupted_file_is_refused(env: Env) -> None:
    path = make_backup(env)
    data = bytearray(path.read_bytes())
    i = data.find(b"Babi")  # inside the stored save (deflated, so flip something else too)
    data[len(data) // 3] ^= 0xFF
    if i > 0:
        data[i] ^= 0xFF
    path.write_bytes(bytes(data))
    with pytest.raises(BackupError) as exc:
        archive.verify(path)
    assert exc.value.code in ("corrupt", "bad_manifest")


def test_not_a_zip(tmp_path: Path) -> None:
    p = tmp_path / "bmo-backup-20261201-101010.zip"
    p.write_bytes(b"hello")
    with pytest.raises(BackupError, match="corrupt"):
        archive.verify(p)


def test_checksum_mismatch(env: Env) -> None:
    path = make_backup(env)
    rewrite(path, lambda e: e.update({"game/settings.json": b'{"volume": 9}'}))
    with pytest.raises(BackupError, match="corrupt"):
        archive.verify(path)


@pytest.mark.parametrize(
    "edit",
    [
        lambda e: e.pop("manifest.json"),
        lambda e: e.update({"manifest.json": b"{not json"}),
        lambda e: e.update({"manifest.json": b"[]"}),
        lambda e: e.update({"manifest.json": b'{"format": 1, "files": "x"}'}),
    ],
)
def test_invalid_manifest(env: Env, edit: Any) -> None:
    path = make_backup(env)
    rewrite(path, edit)
    with pytest.raises(BackupError, match="bad_manifest"):
        archive.verify(path)


def test_manifest_must_list_exactly_the_files(env: Env) -> None:
    path = make_backup(env)

    def drop_listing(e: dict[str, bytes]) -> None:
        m = json.loads(e["manifest.json"])
        m["files"] = m["files"][1:]
        e["manifest.json"] = json.dumps(m).encode()

    rewrite(path, drop_listing)
    with pytest.raises(BackupError, match="bad_manifest"):
        archive.verify(path)


def test_incompatible_versions(env: Env) -> None:
    path = make_backup(env)

    def future(e: dict[str, bytes]) -> None:
        m = json.loads(e["manifest.json"])
        m["format"] = 2
        e["manifest.json"] = json.dumps(m).encode()

    rewrite(path, future)
    with pytest.raises(BackupError, match="incompatible"):
        archive.verify(path)

    path = make_backup(env)

    def newer_db(e: dict[str, bytes]) -> None:
        m = json.loads(e["manifest.json"])
        m["schemas"]["assistantDb"] = 99
        e["manifest.json"] = json.dumps(m).encode()

    rewrite(path, newer_db)
    with pytest.raises(BackupError, match="incompatible"):
        archive.verify(path)


@pytest.mark.parametrize(
    "name",
    [
        "../evil.json",
        "/etc/passwd",
        "game/../../evil.json",
        "game/slots/main/../../../x.json",
        "photos/..\\..\\x.jpg",
        "assistant/spotify.json",
        ".env",
        "game/slots/main/backup-1.json",
        "photos/evil.sh",
        "game/slots/UPPER/save.json",
    ],
)
def test_entries_outside_the_layout_are_refused(env: Env, name: str) -> None:
    path = make_backup(env)

    def add(e: dict[str, bytes]) -> None:
        e[name] = b"{}"
        fix_manifest(e)

    rewrite(path, add)
    with pytest.raises(BackupError, match="unexpected_file"):
        archive.verify(path)


def test_symlinks_and_directories_are_refused(env: Env) -> None:
    path = make_backup(env)
    with zipfile.ZipFile(path) as zf:
        entries = {n: zf.read(n) for n in zf.namelist()}
    with zipfile.ZipFile(path, "w") as zf:
        for n, d in entries.items():
            if n == "game/settings.json":
                info = zipfile.ZipInfo(n)
                info.external_attr = (stat.S_IFLNK | 0o777) << 16
                zf.writestr(info, b"/home/bmo/.ssh/id_rsa")
            else:
                zf.writestr(n, d)
    with pytest.raises(BackupError, match="unexpected_file"):
        archive.verify(path)

    with zipfile.ZipFile(path, "w") as zf:
        for n, d in entries.items():
            zf.writestr(n, d)
        zf.writestr(zipfile.ZipInfo("photos/"), b"")
    with pytest.raises(BackupError, match="unexpected_file"):
        archive.verify(path)


def test_zip_bombs_are_refused(env: Env, monkeypatch: pytest.MonkeyPatch) -> None:
    path = make_backup(env)

    def bomb(e: dict[str, bytes]) -> None:
        e["game/slots/bomb/save.json"] = b"0" * 5_000_000
        fix_manifest(e)

    with zipfile.ZipFile(path) as zf:
        entries = {n: zf.read(n) for n in zf.namelist()}
    bomb(entries)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as zf:
        for n, d in entries.items():
            zf.writestr(n, d)
    with pytest.raises(BackupError, match="too_big"):
        archive.verify(path)

    path = make_backup(env)
    monkeypatch.setattr(archive, "MAX_ENTRIES", 3)
    with pytest.raises(BackupError, match="too_big"):
        archive.verify(path)


def test_duplicate_entries_are_refused(env: Env) -> None:
    path = make_backup(env)
    with zipfile.ZipFile(path, "a") as zf, pytest.warns(UserWarning):
        zf.writestr("game/settings.json", b"{}")
    with pytest.raises(BackupError, match="unexpected_file"):
        archive.verify(path)


def test_backup_ids_never_become_paths(env: Env) -> None:
    make_backup(env)
    for bad in (
        "internal/../../game/settings.json",
        "internal/bmo-backup-x.zip",
        "../internal/bmo-backup-20261201-101010.zip",
        "usb:../x/bmo-backup-20261201-101010.zip",
    ):
        assert run(env.svc.prepare(bad))["ok"] is False


# --- restoring ----------------------------------------------------------------------------------


def test_full_backup_and_restore(tmp_path: Path) -> None:
    a = Env(tmp_path, "a")
    path = make_backup(a, "usb:PENDRIVE")

    b = Env(tmp_path, "b")  # another card, other data
    (b.dirs.game / "slots" / "main" / "save.json").write_text(save(name="Outro"))
    (b.dirs.game / "slots" / "aventura2").mkdir()
    (b.dirs.game / "slots" / "aventura2" / "save.json").write_text(save())
    for f in b.dirs.photos.iterdir():
        f.unlink()
    b.memory.clear()
    b.memory.add("outra coisa", "outro")
    assert b.photos.count() == 0
    # Plug a's USB drive into b.
    shutil.copytree(a.usb / "PENDRIVE" / "BMO-backups", b.usb / "PENDRIVE" / "BMO-backups")

    prep = run(b.svc.prepare(f"usb:PENDRIVE/{path.name}"))
    assert prep["ok"]
    assert prep["backup"]["adventures"] == 1
    assert prep["backup"]["photos"] == 1
    assert prep["backup"]["memories"] is True
    # Nothing changed yet.
    assert "Outro" in (b.dirs.game / "slots" / "main" / "save.json").read_text()

    res = run(b.svc.confirm(prep["token"]))
    assert res["ok"] and res["reload"] is True
    assert res["safetyBackup"].startswith("bmo-antes-de-restaurar-")
    assert (b.backups / res["safetyBackup"]).exists()

    assert "Babi" in (b.dirs.game / "slots" / "main" / "save.json").read_text()
    assert not (b.dirs.game / "slots" / "aventura2").exists()
    assert (b.dirs.game / "settings.json").read_text() == '{"volume": 3}'
    assert b.photos.count() == 1  # the album's cache was reset
    assert [m["content"] for m in b.memory.list()] == ["Babi gosta de trens"]
    assert (b.dirs.assistant / "spotify.json").exists()  # credentials untouched
    assert not list(b.dirs.game.parent.glob(".restore-new-*"))
    assert not list(b.dirs.game.parent.glob(".*before-restore*"))
    assert not (b.backups / archive.MARKER).exists()

    # The safety copy brings the previous state back.
    res2 = restore(b, f"internal/{res['safetyBackup']}")
    assert res2["ok"]
    assert "Outro" in (b.dirs.game / "slots" / "main" / "save.json").read_text()
    assert [m["content"] for m in b.memory.list()] == ["outra coisa"]


def test_restore_needs_the_token_once_and_in_time(env: Env) -> None:
    path = make_backup(env)
    now = [0.0]
    env.svc._clock = lambda: now[0]
    prep = run(env.svc.prepare(f"internal/{path.name}"))
    assert run(env.svc.confirm("wrong")) == {"ok": False, "error": "not_confirmed"}
    assert run(env.svc.confirm(prep["token"])) == {"ok": False, "error": "not_confirmed"}

    prep = run(env.svc.prepare(f"internal/{path.name}"))
    now[0] = 61.0
    assert run(env.svc.confirm(prep["token"])) == {"ok": False, "error": "expired"}

    prep = run(env.svc.prepare(f"internal/{path.name}"))
    env.svc.cancel()
    assert run(env.svc.confirm(prep["token"])) == {"ok": False, "error": "not_confirmed"}


def test_restore_waits_for_activities(env: Env) -> None:
    path = make_backup(env)
    env.busy = "game"
    prep = run(env.svc.prepare(f"internal/{path.name}"))
    assert run(env.svc.confirm(prep["token"])) == {"ok": False, "error": "busy", "reason": "game"}
    assert not list(env.backups.glob("bmo-antes-de-restaurar-*"))


def test_restore_refused_without_space(env: Env, monkeypatch: pytest.MonkeyPatch) -> None:
    path = make_backup(env)
    import app.backup.service as service

    Usage = namedtuple("Usage", "total used free")
    monkeypatch.setattr(service.shutil, "disk_usage", lambda _: Usage(10, 10, 1000))
    assert run(env.svc.prepare(f"internal/{path.name}")) == {"ok": False, "error": "no_space"}


def test_file_changed_after_the_check(env: Env) -> None:
    path = make_backup(env)
    prep = run(env.svc.prepare(f"internal/{path.name}"))
    rewrite(path, lambda e: e.update({"game/settings.json": b'{"volume": 9}'}))
    res = run(env.svc.confirm(prep["token"]))
    assert res == {"ok": False, "error": "corrupt"}
    assert (env.dirs.game / "settings.json").read_text() == '{"volume": 3}'


def test_failure_during_the_swap_puts_everything_back(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = make_backup(env)
    (env.dirs.game / "settings.json").write_text('{"volume": 7}')
    env.memory.add("nova", "outro")
    real = os.replace
    calls = []

    def flaky(src: Any, dst: Any) -> None:
        calls.append((src, dst))
        if str(dst) == str(env.dirs.photos) and len([c for c in calls if c[1] == dst]) == 1:
            raise OSError("card removed")  # game already swapped, photos fail (once)
        real(src, dst)

    monkeypatch.setattr(archive.os, "replace", flaky)
    res = restore(env, f"internal/{path.name}")
    monkeypatch.setattr(archive.os, "replace", real)
    assert res == {"ok": False, "error": "restore_failed"}
    assert (env.dirs.game / "settings.json").read_text() == '{"volume": 7}'
    assert env.photos.count() == 1
    assert sorted(m["content"] for m in env.memory.list()) == ["Babi gosta de trens", "nova"]
    assert not (env.backups / archive.MARKER).exists()
    assert not list(env.dirs.game.parent.glob(".*restore*"))


def test_power_cut_during_the_swap_is_rolled_back_on_start(tmp_path: Path) -> None:
    env = Env(tmp_path)
    live, other = env.dirs.game, env.dirs.photos
    new_game = live.with_name(".restore-new-game")
    new_game.mkdir()
    (new_game / "settings.json").write_text('{"volume": 1}')
    new_photos = other.with_name(".restore-new-photos")
    new_photos.mkdir()
    env.backups.mkdir()
    # Simulate the cut: the marker is written, game is swapped, photos are not.
    marker_plan = [
        {"live": str(live), "old": str(live.with_name(".game.before-restore-x")), "hadOld": True},
        {
            "live": str(other),
            "old": str(other.with_name(".photos.before-restore-x")),
            "hadOld": True,
        },
    ]
    (env.backups / archive.MARKER).write_text(json.dumps(marker_plan))
    os.replace(live, live.with_name(".game.before-restore-x"))
    os.replace(new_game, live)

    again = BackupService(env.dirs, env.backups, db=lambda: None, locks=env.svc._locks)
    assert again.recover_on_start() is True
    assert (live / "settings.json").read_text() == '{"volume": 3}'
    assert (live / "slots" / "main" / "save.json").exists()
    assert (other / "index.json").exists()
    assert not new_photos.exists()
    assert not (env.backups / archive.MARKER).exists()
    assert again.recover_on_start() is False


def test_restore_older_memories_schema(env: Env) -> None:
    path = make_backup(env)

    def v1(e: dict[str, bytes]) -> None:
        tmp = env.backups / "v1.db"
        tmp.write_bytes(e["assistant/assistant.db"])
        import sqlite3

        c = sqlite3.connect(tmp)
        c.execute("CREATE TABLE alarms (id TEXT)")
        c.execute("PRAGMA user_version=1")
        c.commit()
        c.close()
        e["assistant/assistant.db"] = tmp.read_bytes()
        tmp.unlink()
        fix_manifest(e)
        m = json.loads(e["manifest.json"])
        m["format"] = 1
        m["schemas"] = {"assistantDb": 1, "saves": {}}
        e["manifest.json"] = json.dumps(m).encode()

    rewrite(path, v1)
    assert restore(env, f"internal/{path.name}")["ok"]
    assert env.db.execute("PRAGMA user_version").fetchone()[0] == 2
    tables = {r[0] for r in env.db.execute("SELECT name FROM sqlite_master")}
    assert "alarms" not in tables  # alarms stay removed
    assert [m["content"] for m in env.memory.list()] == ["Babi gosta de trens"]


def test_corrupt_memories_database_is_refused_before_anything_changes(env: Env) -> None:
    path = make_backup(env)

    def broken(e: dict[str, bytes]) -> None:
        e["assistant/assistant.db"] = b"not a database" * 100
        fix_manifest(e)

    rewrite(path, broken)
    (env.dirs.game / "settings.json").write_text('{"volume": 7}')
    assert restore(env, f"internal/{path.name}") == {"ok": False, "error": "corrupt"}
    assert (env.dirs.game / "settings.json").read_text() == '{"volume": 7}'
    assert len(env.memory.list()) == 1


# --- the API --------------------------------------------------------------------------------------


def test_api_is_screen_only_and_never_serves_files(tmp_path: Path) -> None:
    from tests.test_api import make_client

    with make_client(
        env="development",
        save_dir=tmp_path / "game",
        photos_dir=tmp_path / "photos",
        assistant_data_dir=tmp_path / "assistant",
        backup_dir=tmp_path / "backups",
        backup_usb_roots=[str(tmp_path / "media")],
    ) as client:
        assert client.get("/api/data/storage").status_code == 403
        assert client.post("/api/data/backup", json={"destination": "internal"}).status_code == 403
        local = {"X-BMO-Local": "1"}
        evil = {**local, "Origin": "https://evil.example"}
        assert client.get("/api/data/storage", headers=evil).status_code == 403

        res = client.post("/api/data/backup", json={"destination": "internal"}, headers=local)
        assert res.json()["ok"] is True
        storage = client.get("/api/data/storage", headers=local).json()
        assert storage["destinations"][0]["id"] == "internal"
        [b] = storage["backupList"]
        assert "path" not in b and str(tmp_path) not in json.dumps(storage)
        prep = client.post("/api/data/restore/prepare", json={"backup": b["id"]}, headers=local)
        assert prep.json()["ok"] is True
        res = client.post(
            "/api/data/restore/confirm", json={"token": prep.json()["token"]}, headers=local
        )
        assert res.json()["ok"] is True
        # No route hands out a backup.
        paths = {getattr(r, "path", "") for r in client.app.routes}  # type: ignore[attr-defined]
        assert not any("download" in p or p.startswith("/api/data/files") for p in paths)
