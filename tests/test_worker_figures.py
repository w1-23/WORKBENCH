# SPDX-License-Identifier: AGPL-3.0-only
"""Worker figure intake: identity/session scoping, tickets, import and thumbnails."""
import io
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from wb.api import create_app
from wb.auth import issue
from wb.bundle import InputAsset, digest
from wb.frozen_inputs import FrozenInputs

KEY = b"h" * 32
SECRET = b"s" * 32
BASE = "/api/v1"
RUNTIME = "a" * 64
SOURCE = b"fig, ax = plt.subplots()\nax.set_title('Worker title')\n"
REF_A = "1" * 32
REF_B = "2" * 32


def png():
    stream = io.BytesIO()
    Image.new("RGB", (24, 18), "teal").save(stream, format="PNG")
    return stream.getvalue()


def fake_render(language, source, settings, **_bundle):
    patches = settings.get("native_patches") or []
    elements = [
        {"gid": "figure", "role": "figure", "label": "整张图", "bbox": [0, 0, 1, 1],
         "editable": [{"prop": "size_mm", "value": [100.0, 60.0]}]},
        {"gid": "axes_0.title", "role": "title", "label": "标题", "identity": "title-identity",
         "bbox": [.1, .1, .5, .1], "editable": [{"prop": "text", "value": "Worker title"},
                                               {"prop": "color", "value": "#112233"}]},
    ]
    for patch in patches:
        for element in elements:
            if element["gid"] != patch["gid"]:
                continue
            field = next((item for item in element["editable"] if item["prop"] == patch["prop"]), None)
            if field is None:
                element["editable"].append({"prop": patch["prop"], "value": patch["value"]})
            else:
                field["value"] = patch["value"]
    return {"renderer": {"id": "tavotto-matplotlib", "version": "0.21.3"}, "editability": "semantic",
            "panels": [{"id": "axes_0", "label": "面板"}], "objects": [], "limitations": [],
            "native_manifest": {"size_mm": [100.0, 60.0], "elements": elements, "groups": []},
            "native_editability": "semantic", "capture": {"ordinal": 0, "count": 1, "signature": "b" * 64}}, {
                "png": png(), "svg": b'<svg xmlns="http://www.w3.org/2000/svg"/>', "pdf": b"%PDF-1.4",
            }[settings["format"]]


def frozen(version=1):
    return FrozenInputs(InputAsset.snapshot("render.py", digest(SOURCE), SOURCE), (), ("chart",), version)


class HostLibrary:
    """A Host bridge double: items are scoped by the authenticated account."""

    def __init__(self, entries=None):
        self.entries = entries if entries is not None else {
            "host:51": [{"ref": REF_A, "label": "会话图件", "origin": "session", "origin_label": "会话 123",
                         "created_at": "2026-11-28T12:00:00Z", "worker_status": "ready",
                         "render_version": 1, "preview_path": f"/_internal/workbench/frozen-bundles/{REF_A}/1/preview"}],
            "host:52": [{"ref": REF_B, "label": "另一账号图件", "origin": "task", "origin_label": "任务 9",
                         "created_at": "2026-11-28T12:30:00Z", "worker_status": "ready",
                         "render_version": 1, "preview_path": f"/_internal/workbench/frozen-bundles/{REF_B}/1/preview"}],
        }
        self.previewed = []

    def worker_figures(self, session):
        return list(self.entries.get(session.user, []))

    def worker_preview(self, session, path):
        self.previewed.append((session.user, path))
        return png(), "image/png"

    def frozen_inputs(self, session, ref, render_version=1):
        assert ref in {REF_A, REF_B}
        return frozen(render_version)


def app(tmp_path, library=None):
    return create_app(db_path=tmp_path / "worker.sqlite3", run=fake_render, secret=SECRET,
                      host_key=KEY, library=library or HostLibrary(), runtime=lambda _language: RUNTIME)


@pytest.fixture(autouse=True)
def insecure_cookie(monkeypatch):
    monkeypatch.setenv("WORKBENCH_SECURE_COOKIE", "0")


def launch(client, user="51", project="session:s1", frozen_project=REF_A):
    ticket = issue(KEY, "citrus-workbench-launch", "citrus-workbench", {
        "jti": uuid4().hex, "user_ref": user, "project_ref": project, "return_to": "/",
        **({"frozen_project": frozen_project} if frozen_project else {}),
    })
    assert client.post(BASE + "/launch", json={"ticket": ticket}).status_code == 200


def listing(client):
    response = client.get(BASE + "/worker-figures")
    assert response.status_code == 200, response.text[:400]
    return response.json()["figures"]


def test_listing_requires_a_session_and_is_scoped_to_account_and_conversation(tmp_path):
    application = app(tmp_path)
    with TestClient(application) as client:
        assert client.get(BASE + "/worker-figures").status_code == 401
        launch(client, user="51", project="session:s1")
        mine = listing(client)
        assert [item["label"] for item in mine] == ["会话图件"]
        assert mine[0]["origin"] == "session" and mine[0]["worker_status"] == "ready"
        assert mine[0]["render_version"] == 1 and mine[0]["imported"] is False
        assert mine[0]["thumbnail_url"].startswith("worker-figures/")
        assert "ref" not in mine[0] and REF_A not in str(mine[0])
    with TestClient(application) as other:
        launch(other, user="52", project="session:s2", frozen_project=REF_B)
        theirs = listing(other)
        assert [item["label"] for item in theirs] == ["另一账号图件"]
        # A ticket minted for account 51 is never accepted for account 52.
        stolen = mine[0]["ticket"]
        assert other.post(BASE + "/figures/import-worker", json={"ticket": stolen}).status_code == 401
        assert other.get(BASE + "/worker-figures/" + stolen + "/thumbnail").status_code == 401
        assert other.get(BASE + "/figures").json() == {"figures": []}


def test_ticket_is_bound_to_the_conversation_that_listed_it(tmp_path):
    application = app(tmp_path)
    with TestClient(application) as client:
        launch(client, user="51", project="session:s1")
        ticket = listing(client)[0]["ticket"]
        # Same account, another conversation: the ticket does not travel.
        launch(client, user="51", project="session:s2")
        assert client.post(BASE + "/figures/import-worker", json={"ticket": ticket}).status_code == 401
        assert client.get(BASE + "/worker-figures/" + ticket + "/thumbnail").status_code == 401


def test_explicit_import_opens_once_and_refresh_reports_it_imported(tmp_path):
    library = HostLibrary()
    application = app(tmp_path, library)
    with TestClient(application) as client:
        launch(client, user="51", project="session:s1")
        item = listing(client)[0]
        thumbnail = client.get(BASE + "/worker-figures/" + item["ticket"] + "/thumbnail")
        assert thumbnail.status_code == 200 and thumbnail.headers["content-type"] == "image/png"
        assert thumbnail.content == png()
        assert library.previewed and library.previewed[0][1].startswith("/_internal/workbench/frozen-bundles/")
        opened = client.post(BASE + "/figures/import-worker", json={"ticket": item["ticket"]})
        assert opened.status_code == 201, opened.text[:400]
        figure_id = opened.json()["figure_id"]
        assert opened.json()["host_render_version"] == 1
        assert client.get(BASE + "/figures/" + figure_id).json()["revision"] == 1
        refreshed = listing(client)
        assert refreshed[0]["imported"] is True and refreshed[0]["figure_id"] == figure_id
        assert refreshed[0]["thumbnail_url"] == f"figures/{figure_id}/preview"
        # One ticket opens one figure; replay is a conflict and creates nothing new.
        assert client.post(BASE + "/figures/import-worker", json={"ticket": item["ticket"]}).status_code == 409
        assert len(client.get(BASE + "/figures").json()["figures"]) == 1


def test_host_unavailable_falls_back_to_the_launch_offered_figure(tmp_path):
    class Silent:
        def frozen_inputs(self, session, ref, render_version=1):
            assert (ref, render_version) == (REF_A, 1)
            return frozen(1)

    with TestClient(app(tmp_path, Silent())) as client:
        launch(client, user="51", project="session:s1")
        item, = listing(client)
        assert item["label"] == "本次会话的 Worker 图件" and item["worker_status"] == "unknown"
        assert item["thumbnail_url"] is None and item["imported"] is False
        opened = client.post(BASE + "/figures/import-worker", json={"ticket": item["ticket"]})
        assert opened.status_code == 201
        assert listing(client)[0]["imported"] is True


def test_forged_or_tampered_tickets_are_rejected(tmp_path):
    with TestClient(app(tmp_path)) as client:
        launch(client, user="51", project="session:s1")
        ticket = listing(client)[0]["ticket"]
        payload, signature = ticket.split(".")
        flipped = payload[:-2] + ("aa" if payload[-2:] != "aa" else "bb") + "." + signature
        assert client.post(BASE + "/figures/import-worker", json={"ticket": flipped}).status_code == 401
        assert client.post(BASE + "/figures/import-worker", json={"ticket": "x" * 40}).status_code == 401
        assert client.get(BASE + "/worker-figures/" + "x" * 40 + "/thumbnail").status_code == 401


def test_library_inventory_is_validated_before_it_reaches_the_browser(tmp_path):
    class Bad:
        def worker_figures(self, session):
            raise AssertionError("validated by Library, not here")

    # A malformed Host payload is reported by Library as unavailable; the
    # workbench never forwards raw host fields.
    from wb.library import LibraryUnavailable

    class Broken:
        def worker_figures(self, session):
            raise LibraryUnavailable

    with TestClient(app(tmp_path, Broken())) as client:
        launch(client, user="51", project="session:s1")
        assert listing(client)[0]["worker_status"] == "unknown"
