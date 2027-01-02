from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlmodel import Session

from kubeevents import health
from kubeevents.app import CachedStaticFiles
from kubeevents.config import get_settings
from kubeevents.db import get_engine
from kubeevents.store import save_events
from kubeevents.watcher import to_record

from .conftest import make_event


@pytest.fixture
def events() -> None:
    save_events(
        [
            to_record(make_event(uid="e1", namespace="alpha", message="Back-off restarting failed container")),
            to_record(make_event(uid="e2", namespace="alpha", event_type="Normal", reason="Pulled", message="ok")),
            to_record(make_event(uid="e3", namespace="beta", kind="Node", involved_name="node-1", message="NodeReady")),
        ]
    )


def test_healthz(client: TestClient) -> None:
    assert client.get("/healthz").json() == {"status": "ok"}


def test_readyz_ok(client: TestClient) -> None:
    response = client.get("/readyz")
    assert response.status_code == 200
    assert response.json()["status"] == "ready"


def test_readyz_db_failure(client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from sqlmodel import create_engine

    broken = create_engine(f"sqlite:///{tmp_path}/missing/dir/x.db")
    monkeypatch.setattr(health, "get_engine", lambda: broken)

    response = client.get("/readyz")
    assert response.status_code == 503
    assert response.json()["details"] == "db not ready"


def test_readyz_background_stopped(client: TestClient) -> None:
    class FinishedTask:
        def done(self) -> bool:
            return True

    client.app.state.runtime.background = FinishedTask()  # type: ignore[attr-defined]

    response = client.get("/readyz")
    assert response.status_code == 503
    assert response.json()["details"] == "background tasks stopped"


@pytest.mark.usefixtures("events")
def test_search_filters_and_pagination(client: TestClient) -> None:
    data = client.get("/events/search", params={"namespace": "alpha", "page_size": 1}).json()
    assert data["total"] == 2
    assert data["pages"] == 2
    assert len(data["items"]) == 1

    data = client.get("/events/search", params={"type": "Warning", "kind": "Node"}).json()
    assert [item["uid"] for item in data["items"]] == ["e3"]


@pytest.mark.usefixtures("events")
def test_search_fulltext_and_short_query(client: TestClient) -> None:
    data = client.get("/events/search", params={"q": "restarting FAILED"}).json()
    assert [item["uid"] for item in data["items"]] == ["e1"]

    # Zwei Zeichen laufen über LIKE statt über den Trigramm-Index
    data = client.get("/events/search", params={"q": "ok"}).json()
    assert [item["uid"] for item in data["items"]] == ["e2"]


@pytest.mark.usefixtures("events")
def test_search_time_window(client: TestClient) -> None:
    future = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
    data = client.get("/events/search", params={"since": future}).json()
    assert data["total"] == 0


@pytest.mark.usefixtures("events")
def test_event_timestamps_have_timezone(client: TestClient) -> None:
    item = client.get("/events/latest").json()[0]
    assert item["created_at"].endswith("Z")
    assert item["first_timestamp"].endswith("Z")


@pytest.mark.usefixtures("events")
def test_facets(client: TestClient) -> None:
    assert client.get("/events/facets").json() == {"namespaces": ["alpha", "beta"], "kinds": ["Node", "Pod"]}


@pytest.mark.usefixtures("events")
def test_stats(client: TestClient) -> None:
    data = client.get("/events/stats", params={"hours": 1}).json()
    assert data["total"] == 3
    assert data["by_type"] == {"Warning": 2, "Normal": 1}
    assert data["namespaces"] == 2
    assert {"namespace": "alpha", "count": 1} in data["top_warning_namespaces"]
    assert set(data["watcher"]) == {"restarts", "errors"}


@pytest.mark.usefixtures("events")
def test_fulltext_index_follows_deletes(client: TestClient) -> None:
    with Session(get_engine()) as session:
        session.execute(text("DELETE FROM k8sevent WHERE uid = 'e1'"))
        session.commit()

    data = client.get("/events/search", params={"q": "restarting"}).json()
    assert data["total"] == 0


def test_llms_txt(client: TestClient) -> None:
    response = client.get("/llms.txt")
    assert response.status_code == 200
    assert response.headers["content-type"] == "text/plain; charset=utf-8"
    assert response.text.startswith("# kubeevents\n")
    assert "/events/search" in response.text


def test_index_no_cache(client: TestClient) -> None:
    response = client.get("/")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-cache"


@pytest.mark.parametrize("path", ["/static/app.js", "/static/style.css", "/static/favicon.svg"])
def test_static_cached(client: TestClient, path: str) -> None:
    response = client.get(path)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "max-age=300, public"


def test_static_index_html_no_cache(client: TestClient, tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<p>x</p>")
    app = FastAPI()
    app.mount("/s", CachedStaticFiles(directory=tmp_path, max_age=300))
    response = TestClient(app).get("/s/index.html")
    assert response.headers["cache-control"] == "no-cache"
    assert "etag" in response.headers


def test_api_has_no_static_cache_header(client: TestClient) -> None:
    assert "max-age" not in client.get("/healthz").headers.get("cache-control", "")


def test_static_max_age_zero(monkeypatch: pytest.MonkeyPatch) -> None:
    from kubeevents.app import create_app

    monkeypatch.setenv("STATIC_MAX_AGE", "0")
    get_settings.cache_clear()
    with TestClient(create_app(get_settings(), background=False)) as zero_client:
        assert zero_client.get("/static/app.js").headers["cache-control"] == "no-cache"


def test_static_etag_revalidation(client: TestClient) -> None:
    etag = client.get("/static/app.js").headers["etag"]
    assert client.get("/static/app.js", headers={"If-None-Match": etag}).status_code == 304


def test_gzip(client: TestClient) -> None:
    response = client.get("/static/app.js", headers={"Accept-Encoding": "gzip"})
    assert response.headers["content-encoding"] == "gzip"
