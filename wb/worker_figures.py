# SPDX-License-Identifier: AGPL-3.0-only
"""Identity- and session-scoped Worker figure intake for the workbench.

The Workbench itself never walks Host storage. The Host bridge answers with the
Worker renders this account already owns, and only for the conversation that is
opening the workbench; when that bridge is absent the launch ticket's single
frozen render remains the only entry. Every listed entry is handed out with a
short-lived ticket bound to owner, conversation, project and preview path, so a
ticket cannot be replayed by another account, another conversation, or for a
different Host path.
"""
import time
from uuid import uuid4

from .auth import InvalidTicket, issue, verify
from .library import LibraryMissing, LibraryUnavailable

PURPOSE = "workbench-worker-figure"
AUDIENCE = "citrus-workbench-worker"
LIFETIME = 120
MAX_ITEMS = 50


def _entry(item):
    return {"ref": item["ref"], "label": item.get("label") or "",
            "origin": item.get("origin") or "session",
            "origin_label": item.get("origin_label") or "",
            "created_at": item.get("created_at") or "",
            "worker_status": item.get("worker_status") or "unknown",
            "render_version": int(item.get("render_version") or 1),
            "preview_path": item.get("preview_path") or ""}


class WorkerFigures:
    def __init__(self, store, library, key):
        self.store, self.library, self.key = store, library, key

    def _host_entries(self, session):
        reader = getattr(self.library, "worker_figures", None)
        if reader is None:
            return []
        try:
            items = reader(session)
        except (LibraryMissing, LibraryUnavailable):
            return []
        entries = []
        for item in items[:MAX_ITEMS]:
            data = item.model_dump() if hasattr(item, "model_dump") else dict(item)
            entries.append(_entry(data))
        return entries

    @staticmethod
    def _offered(session):
        if not session.frozen_project:
            return []
        return [{"ref": session.frozen_project, "label": "本次会话的 Worker 图件", "origin": "session",
                 "origin_label": session.project, "created_at": "", "worker_status": "unknown",
                 "render_version": session.frozen_render_version, "preview_path": ""}]

    def _ticket(self, session, session_ref, entry):
        return issue(self.key, PURPOSE, AUDIENCE, {
            "jti": uuid4().hex, "owner": session.owner, "session_ref": session_ref,
            "user_ref": session.user, "project_ref": session.project,
            "worker_ref": entry["ref"], "render_version": entry["render_version"],
            "preview_path": entry["preview_path"],
        }, lifetime=LIFETIME)

    def claims(self, session, session_ref, ticket):
        """Verify a Worker ticket and require the exact issuing identity."""
        payload = verify(self.key, PURPOSE, AUDIENCE, ticket, max_lifetime=LIFETIME)
        if (payload.get("owner") != session.owner or payload.get("session_ref") != session_ref
                or payload.get("project_ref") != session.project or payload.get("user_ref") != session.user):
            raise InvalidTicket
        worker_ref, version = payload.get("worker_ref"), payload.get("render_version")
        path = payload.get("preview_path", "")
        if (not isinstance(worker_ref, str) or type(version) is not int or version < 1
                or not isinstance(path, str) or (path and not path.startswith("/_internal/workbench/"))):
            raise InvalidTicket
        return payload

    def listing(self, session, session_ref):
        entries = self._host_entries(session) or self._offered(session)
        imported = self.store.frozen_figures(session.owner)
        figures = []
        for entry in entries:
            ticket = self._ticket(session, session_ref, entry)
            known = imported.get((entry["ref"], entry["render_version"]))
            if known:
                thumbnail = f"figures/{known['figure_id']}/preview"
            elif entry["preview_path"]:
                thumbnail = f"worker-figures/{ticket}/thumbnail"
            else:
                thumbnail = None
            figures.append({
                "ticket": ticket, "label": entry["label"], "origin": entry["origin"],
                "origin_label": entry["origin_label"], "generated_at": entry["created_at"],
                "worker_status": entry["worker_status"], "render_version": entry["render_version"],
                "imported": bool(known), "figure_id": known["figure_id"] if known else None,
                "thumbnail_url": thumbnail,
            })
        return {"figures": figures}

    def thumbnail(self, session, session_ref, ticket):
        payload = self.claims(session, session_ref, ticket)
        return self.library.worker_preview(session, payload["preview_path"])

    def import_figure(self, session, session_ref, figures, ticket):
        payload = self.claims(session, session_ref, ticket)
        # A Worker ticket opens one figure once; replay is a conflict, not a new import.
        self.store.consume_ticket(payload["jti"], int(time.time()), payload["exp"])
        frozen = self.library.frozen_inputs(session, payload["worker_ref"], payload["render_version"])
        return figures.import_frozen(session.owner, payload["worker_ref"], payload["render_version"], frozen)
