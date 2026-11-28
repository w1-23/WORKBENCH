# SPDX-License-Identifier: AGPL-3.0-only
"""Server-side native group operations: CAS revisions, batch style, locks."""
import io
import copy

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from wb.api import create_app

BASE = "/api/v1"
SECRET = b"s" * 32
SOURCE = b"import matplotlib.pyplot as plt\nfig, (a, b) = plt.subplots(ncols=2)\n"
GROUP = "group_axes"

MANIFEST = {
    "size_mm": [100.0, 60.0],
    "elements": [
        {"gid": "figure", "role": "figure", "label": "整张图", "bbox": [0, 0, 1, 1],
         "editable": [{"prop": "size_mm", "value": [100.0, 60.0]}]},
        {"gid": "axes_0", "role": "axes", "label": "子图 A", "identity": "axes-a", "bbox": [.05, .1, .4, .8],
         "resizable": True,
         "editable": [{"prop": "position", "value": [.05, .15, .4, .8]},
                      {"prop": "color", "value": "#112233"}, {"prop": "linewidth", "value": 1.2},
                      {"prop": "alpha", "value": 1.0}]},
        {"gid": "axes_1", "role": "axes", "label": "子图 B", "identity": "axes-b", "bbox": [.55, .1, .4, .8],
         "resizable": True,
         "editable": [{"prop": "position", "value": [.55, .15, .4, .8]},
                      {"prop": "color", "value": "#445566"}, {"prop": "linewidth", "value": 0.8}]},
    ],
    "groups": [{"gid": GROUP, "label": "两个子图", "members": ["axes_0", "axes_1"],
                "subplot_gids": ["axes_0", "axes_1"], "colorbar_gid": None, "resizable": True}],
}


def png():
    stream = io.BytesIO()
    Image.new("RGB", (40, 24), "white").save(stream, format="PNG")
    return stream.getvalue()


def render(language, source, settings, **_bundle):
    manifest = copy.deepcopy(MANIFEST)
    for patch in settings.get("native_patches") or []:
        for element in manifest["elements"]:
            if element["gid"] != patch["gid"]:
                continue
            field = next((item for item in element["editable"] if item["prop"] == patch["prop"]), None)
            if field is None:
                element["editable"].append({"prop": patch["prop"], "value": patch["value"]})
            else:
                field["value"] = patch["value"]
    return {"renderer": {"id": "tavotto-matplotlib", "version": "0.21.3"}, "editability": "semantic",
            "panels": [{"id": "axes_0", "label": "面板"}], "objects": [], "limitations": [],
            "native_manifest": manifest, "native_editability": "semantic",
            "capture": {"ordinal": 0, "count": 1, "signature": "b" * 64}}, {
                "png": png(), "svg": b'<svg xmlns="http://www.w3.org/2000/svg"/>', "pdf": b"%PDF-1.4",
            }[settings["format"]]


@pytest.fixture(autouse=True)
def insecure_cookie(monkeypatch):
    monkeypatch.setenv("WORKBENCH_SECURE_COOKIE", "0")


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(db_path=tmp_path / "groups.sqlite3", run=render, secret=SECRET,
                               host_key=b"h" * 32, standalone_token="test")) as client:
        assert client.post(BASE + "/standalone", json={"token": "test"}).status_code == 200
        yield client


def imported(client):
    asset = client.post(BASE + "/assets", headers={"X-Filename": "chart.py"}, content=SOURCE)
    assert asset.status_code == 201, asset.text[:300]
    result = client.post(BASE + "/figures/import", json={
        "source": {"kind": "script", "language": "python", "entrypoint_ref": asset.json()["asset_ref"]},
    })
    assert result.status_code == 201, result.text[:400]
    return "/figures/" + result.json()["figure_id"]


def value(doc, gid, prop):
    element = next(item for item in doc["native_manifest"]["elements"] if item["gid"] == gid)
    return next(item["value"] for item in element["editable"] if item["prop"] == prop)


def test_group_style_applies_to_every_member_as_one_revision(client):
    url = imported(client)
    before = client.get(BASE + url).json()
    assert value(before, "axes_0", "color") == "#112233" and value(before, "axes_1", "color") == "#445566"
    styled = client.post(BASE + f"{url}/groups/{GROUP}/style", json={
        "expected_revision": 1, "prop": "color", "value": "#776655"})
    assert styled.status_code == 200, styled.text[:400]
    doc = styled.json()
    assert doc["revision"] == 2
    assert value(doc, "axes_0", "color") == "#776655" and value(doc, "axes_1", "color") == "#776655"
    # Replaying the same batch is stale: the server never silently re-applies it.
    assert client.post(BASE + f"{url}/groups/{GROUP}/style", json={
        "expected_revision": 1, "prop": "color", "value": "#000000"}).status_code == 409
    assert value(client.get(BASE + url).json(), "axes_0", "color") == "#776655"


def test_group_style_requires_shared_support_and_matching_value_kind(client):
    url = imported(client)
    unsupported = client.post(BASE + f"{url}/groups/{GROUP}/style", json={
        "expected_revision": 1, "prop": "alpha", "value": 0.5})
    assert unsupported.status_code == 422, unsupported.text[:300]
    assert "不支持" in unsupported.json()["detail"]
    wrong_kind = client.post(BASE + f"{url}/groups/{GROUP}/style", json={
        "expected_revision": 1, "prop": "linewidth", "value": "thick"})
    assert wrong_kind.status_code == 422 and "类型不一致" in wrong_kind.json()["detail"]
    geometry = client.post(BASE + f"{url}/groups/{GROUP}/style", json={
        "expected_revision": 1, "prop": "position", "value": [0, 0, 1, 1]})
    assert geometry.status_code == 422 and "移动或缩放" in geometry.json()["detail"]
    # A refusal never advances the revision.
    assert client.get(BASE + url).json()["revision"] == 1


def test_group_style_respects_locks_and_unknown_groups(client):
    url = imported(client)
    locked = client.post(BASE + f"{url}/groups/{GROUP}/style", json={
        "expected_revision": 1, "prop": "color", "value": "#000000", "locked_gids": ["axes_1"]})
    assert locked.status_code == 422 and "锁定" in locked.json()["detail"]
    assert client.post(BASE + f"{url}/groups/missing/style", json={
        "expected_revision": 1, "prop": "color", "value": "#000000"}).status_code == 404


def test_group_move_and_scale_stay_behind_revision_cas(client):
    url = imported(client)
    moved = client.post(BASE + f"{url}/groups/{GROUP}/move", json={
        "expected_revision": 1, "dx_mm": 5, "dy_mm": -2})
    assert moved.status_code == 200, moved.text[:300]
    doc = moved.json()
    assert doc["revision"] == 2
    assert value(doc, "axes_0", "position")[0] == pytest.approx(0.05 + 5 / 100, abs=1e-4)
    assert value(doc, "axes_1", "position")[1] == pytest.approx(0.15 + 2 / 60, abs=1e-4)
    assert client.post(BASE + f"{url}/groups/{GROUP}/move", json={
        "expected_revision": 1, "dx_mm": 1, "dy_mm": 1}).status_code == 409
    scaled = client.post(BASE + f"{url}/groups/{GROUP}/scale", json={"expected_revision": 2, "factor": 1.1})
    assert scaled.status_code == 200
    width_before, width_after = value(doc, "axes_0", "position")[2], value(scaled.json(), "axes_0", "position")[2]
    assert width_after == pytest.approx(width_before * 1.1, abs=1e-3)


def test_locked_group_refuses_atomic_move(client):
    url = imported(client)
    blocked = client.post(BASE + f"{url}/groups/{GROUP}/move", json={
        "expected_revision": 1, "dx_mm": 2, "dy_mm": 2, "locked_gids": ["axes_0"]})
    assert blocked.status_code == 422 and "不可整体变换" in blocked.json()["detail"]
    assert client.get(BASE + url).json()["revision"] == 1
