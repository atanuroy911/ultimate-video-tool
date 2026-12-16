"""Change style (PLAN-STYLES S7): directing again may set the style's kind and its look; the director's own earlier choice then no longer stands."""
import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(ref, monkeypatch):
    from vt.server import projects_routes
    from vt.server.app import app

    class Job:
        def public(self):
            return {"id": "job"}

    monkeypatch.setattr(projects_routes.autopilot, "start_pipeline", lambda *a, **k: Job())
    with TestClient(app) as c:
        yield c


def _run(c, **body):
    return c.post("/api/projects/reference/run", json={"from_stage": "plan", "force": True, **body})


def test_a_film_style_sets_its_kind_and_look(ref, client):
    from vt import styles
    from vt.util import write_json

    write_json(ref.dir / styles.CHOICE_FILE, {"slug": "chalkboard", "name": "Chalkboard", "why": "a lesson"})
    assert _run(client, video_kind="reel", theme="style-ink-wash").status_code == 200
    meta = ref.meta()
    assert meta.theme == "style-ink-wash" and meta.options.look == "reel" and styles.chosen(ref) is None


def test_the_director_may_choose_again_and_a_wrong_look_is_refused(ref, client):
    assert _run(client, video_kind="auto", theme="auto").status_code == 200 and ref.meta().theme == "auto"
    assert _run(client, theme="no-such-look").status_code == 404 and ref.meta().theme == "auto"
