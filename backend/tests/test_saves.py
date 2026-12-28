"""Save files: atomic writes, revisions, backups, corruption and the HTTP API."""

import json
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.saves import SaveConflictError, SaveFileStore, SaveValidationError


def save(revision: int, save_id: str = "adv-1", version: int = 2, **extra: object) -> dict:
    return {"version": version, "meta": {"saveId": save_id, "revision": revision}, **extra}


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def store(tmp_path: Path, clock: Clock) -> SaveFileStore:
    return SaveFileStore(tmp_path, backup_interval=600, clock=clock)


def texts(store: SaveFileStore) -> dict[str, dict | None]:
    return {c["source"]: (json.loads(c["text"]) if c["text"] else None) for c in store.load("main")}


def test_write_and_load(store: SaveFileStore, tmp_path: Path) -> None:
    store.write("main", save(1, player={"outfit": "finn"}))
    loaded = texts(store)
    assert loaded["primary"]["player"] == {"outfit": "finn"}
    assert loaded["backup:1"] is None
    # No temp files left behind.
    assert not list((tmp_path / "slots" / "main").glob("*.tmp"))


def test_previous_save_becomes_backup_1(store: SaveFileStore) -> None:
    store.write("main", save(1))
    store.write("main", save(2))
    loaded = texts(store)
    assert loaded["primary"]["meta"]["revision"] == 2
    assert loaded["backup:1"]["meta"]["revision"] == 1


def test_older_revision_cannot_overwrite_newer(store: SaveFileStore) -> None:
    store.write("main", save(5))
    with pytest.raises(SaveConflictError):
        store.write("main", save(4))
    assert texts(store)["primary"]["meta"]["revision"] == 5
    # Another adventure (new game) needs force, and backs the old one up.
    store.write("main", save(1, save_id="adv-2"), force=True)
    assert texts(store)["backup:1"]["meta"]["saveId"] == "adv-1"


def test_another_adventure_never_overwrites_the_last_backup(store: SaveFileStore) -> None:
    """QA SAVE-2: a save of another adventure (no force) rotates the backups, twice."""
    store.write("main", save(1))
    store.write("main", save(2))  # adv-1 rev 1 in backup-1
    store.write("main", save(1, save_id="adv-2"))
    loaded = texts(store)
    assert loaded["backup:1"]["meta"] == {"saveId": "adv-1", "revision": 2}
    assert loaded["backup:2"]["meta"] == {"saveId": "adv-1", "revision": 1}
    # The next write of the new adventure moves the old one down instead of overwriting it.
    store.write("main", save(2, save_id="adv-2"))
    loaded = texts(store)
    assert loaded["backup:1"]["meta"] == {"saveId": "adv-2", "revision": 1}
    assert loaded["backup:2"]["meta"] == {"saveId": "adv-1", "revision": 2}
    assert loaded["backup:3"]["meta"] == {"saveId": "adv-1", "revision": 1}
    # From then on, writes of the same adventure only refresh backup-1 (as before).
    store.write("main", save(3, save_id="adv-2"))
    loaded = texts(store)
    assert loaded["backup:1"]["meta"] == {"saveId": "adv-2", "revision": 2}
    assert loaded["backup:2"]["meta"] == {"saveId": "adv-1", "revision": 2}


def test_newer_schema_is_never_overwritten(store: SaveFileStore) -> None:
    store.write("main", save(1, version=3))
    with pytest.raises(SaveConflictError):
        store.write("main", save(9, version=2))


def test_historical_backups_rotate_by_interval(store: SaveFileStore, clock: Clock) -> None:
    for rev in range(1, 6):  # many writes in a short time: only backup-1 changes
        store.write("main", save(rev))
        clock.t += 1
    loaded = texts(store)
    assert loaded["backup:1"]["meta"]["revision"] == 4
    assert loaded["backup:3"] is None
    clock.t += 700
    store.write("main", save(6))
    clock.t += 700
    store.write("main", save(7))
    loaded = texts(store)
    assert [loaded[f"backup:{i}"]["meta"]["revision"] for i in (1, 2, 3)] == [6, 5, 4]


def test_corrupt_primary_is_quarantined_not_backed_up(store: SaveFileStore, tmp_path: Path) -> None:
    store.write("main", save(1))
    store.write("main", save(2))
    primary = tmp_path / "slots" / "main" / "save.json"
    primary.write_text('{"version": 2, "meta": {"saveId"')  # torn write
    candidates = store.load("main")
    assert candidates[0]["text"].startswith('{"version"')  # the game sees it and recovers
    store.write("main", save(3))
    loaded = texts(store)
    assert loaded["primary"]["meta"]["revision"] == 3
    assert loaded["backup:1"]["meta"]["revision"] == 1  # the corrupt copy never became a backup
    assert len(list((tmp_path / "slots" / "main" / "corrupted").iterdir())) == 1


def test_crash_between_renames_leaves_a_valid_copy(store: SaveFileStore, tmp_path: Path) -> None:
    store.write("main", save(1))
    store.write("main", save(2))
    d = tmp_path / "slots" / "main"
    # Simulate power loss after step 2 (primary renamed away) but before step 3.
    (d / "save.json").replace(d / "backup-1.json")
    (d / "save.json.tmp").write_text(json.dumps(save(3)))
    loaded = texts(store)
    assert loaded["primary"] is None
    assert loaded["backup:1"]["meta"]["revision"] == 2  # recoverable


def test_restore_and_quarantine(store: SaveFileStore, tmp_path: Path) -> None:
    store.write("main", save(1))
    store.write("main", save(2))
    store.restore("main", "backup:1")
    loaded = texts(store)
    assert loaded["primary"]["meta"]["revision"] == 1
    assert store.quarantine("main", "backup:1") is True
    assert texts(store)["backup:1"] is None


def test_rejects_invalid_payloads(store: SaveFileStore) -> None:
    for bad in ([], {"version": 0}, {"version": 2, "meta": {}}, save(-1)):
        with pytest.raises(SaveValidationError):
            store.write("main", bad)
    with pytest.raises(SaveValidationError):
        store.load("../etc")


def test_settings_are_separate(store: SaveFileStore) -> None:
    assert store.load_settings() is None
    store.write_settings({"masterVolume": 0.5})
    store.write("main", save(1, save_id="adv-9"), force=True)
    assert store.load_settings() == {"masterVolume": 0.5}


# --- HTTP ---------------------------------------------------------------------------------------


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    settings = Settings(  # type: ignore[call-arg]
        _env_file=None, frontend_dist="/nonexistent", save_dir=tmp_path, env="production"
    )
    with TestClient(create_app(settings)) as c:
        yield c


def test_api_round_trip(client: TestClient) -> None:
    assert client.get("/api/game/saves").json() == {"slots": []}
    res = client.put("/api/game/saves/main", json={"save": save(1), "reason": "manual"})
    assert res.status_code == 200
    assert res.json()["revision"] == 1
    candidates = client.get("/api/game/saves/main").json()["candidates"]
    assert json.loads(candidates[0]["text"])["meta"]["revision"] == 1
    assert client.get("/api/game/saves").json()["slots"][0]["slot"] == "main"


def test_api_conflict_and_validation(client: TestClient) -> None:
    client.put("/api/game/saves/main", json={"save": save(3)})
    assert client.put("/api/game/saves/main", json={"save": save(2)}).status_code == 409
    assert client.put("/api/game/saves/main", json={"save": {"version": 2}}).status_code == 422
    assert client.get("/api/game/saves/Bad Slot").status_code == 422


def test_api_settings(client: TestClient) -> None:
    assert client.get("/api/game/settings").json() == {"settings": None}
    client.put("/api/game/settings", json={"settings": {"muted": True}})
    assert client.get("/api/game/settings").json() == {"settings": {"muted": True}}
