"""api /my-star 계약 (contracts-1A 24절, #241). DB에는 대상마다 숫자 하나.

기대값은 규칙에서: 고르면 +1, 바꾸면 이전 것 −1(0 아래로 안 감), 같은 것을 다시 고르면 그대로, 선점 없음.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from api.main import create_app


def get(client, key):
    r = client.get("/my-star", params={"key": key})
    assert r.status_code == 200
    assert set(r.json()) == {"key", "count"}
    return r.json()["count"]


def pick(client, key, prev=None):
    r = client.post("/my-star", json={"key": key, "prev": prev})
    assert r.status_code == 200
    assert r.json()["key"] == key
    return r.json()["count"]


def test_nobody_picked_is_zero(client_no_model):
    assert get(client_no_model, "hip:32349") == 0


def test_pick_counts_up_and_no_claiming(client_no_model):
    c = client_no_model
    assert pick(c, "hip:32349") == 1
    assert pick(c, "hip:32349") == 2  # 다른 사람도 같은 별(선점 없음)
    assert get(c, "hip:32349") == 2
    assert get(c, "hip:91262") == 0


def test_change_moves_one_from_prev(client_no_model):
    c = client_no_model
    pick(c, "hip:32349")
    pick(c, "hip:32349")
    assert pick(c, "m42", prev="hip:32349") == 1
    assert get(c, "hip:32349") == 1


def test_same_again_keeps_count(client_no_model):
    c = client_no_model
    pick(c, "m31")
    assert pick(c, "m31", prev="m31") == 1


def test_prev_never_goes_below_zero(client_no_model):
    c = client_no_model
    assert pick(c, "hip:1", prev="hip:2") == 1
    assert get(c, "hip:2") == 0
    pick(c, "hip:3", prev="hip:2")
    assert get(c, "hip:2") == 0
    # 행이 있고 0일 때도(골랐다가 바꿔서 0이 된 대상) 더 줄지 않음
    pick(c, "hip:5")
    pick(c, "hip:6", prev="hip:5")
    assert pick(c, "hip:7", prev="hip:5") == 1
    assert get(c, "hip:5") == 0


@pytest.mark.parametrize("key", ["hip:0", "hip:120417", "hip:-1", "hip:01", "jupiter", "sun", "", "HIP:1", "hip:1 ",
                                 "hip:1\n", "m31\n"])  # 끝 줄바꿈도 거부(PR #257 검토)
def test_bad_key_is_422(client_no_model, key):
    assert client_no_model.get("/my-star", params={"key": key}).status_code == 422
    assert client_no_model.post("/my-star", json={"key": key}).status_code == 422
    assert client_no_model.post("/my-star", json={"key": "hip:1", "prev": key}).status_code == 422


def test_edge_keys_ok(client_no_model):
    assert get(client_no_model, "hip:1") == 0
    assert get(client_no_model, "hip:120416") == 0
    for k in ("m31", "m42", "m45", "m13", "lmc", "smc"):
        assert get(client_no_model, k) == 0


def test_no_name_or_extra_fields(client_no_model):
    """내가 붙인 이름은 서버로 보내지 않음 — 모르는 필드는 거절"""
    r = client_no_model.post("/my-star", json={"key": "hip:1", "nick": "우리 별"})
    assert r.status_code == 422


def test_no_db_is_503(clock):
    c = TestClient(create_app(None, load_model=False, database_url=lambda: None, clock=clock))
    assert c.get("/my-star", params={"key": "hip:1"}).status_code == 503
    r = c.post("/my-star", json={"key": "hip:1"})
    assert r.status_code == 503
    assert r.json()["detail"] == {"code": "db_unavailable"}


# #295 그만두기(계약 28절 덧붙임, 사람 11/23 23:3x): key = null, prev만 −1(0 아래로 안 감), 응답 {key: null, count: null}
def cancel(client, prev):
    r = client.post("/my-star", json={"key": None, "prev": prev})
    assert r.status_code == 200
    assert r.json() == {"key": None, "count": None}


def test_cancel_takes_one_from_prev_only(client_no_model):
    c = client_no_model
    pick(c, "hip:32349")
    pick(c, "hip:32349")
    pick(c, "m42")
    cancel(c, "hip:32349")
    assert get(c, "hip:32349") == 1
    assert get(c, "m42") == 1  # 다른 대상은 그대로


def test_cancel_never_below_zero(client_no_model):
    c = client_no_model
    cancel(c, "hip:9")  # 아무도 안 고른 별
    assert get(c, "hip:9") == 0
    pick(c, "hip:8")
    cancel(c, "hip:8")
    cancel(c, "hip:8")
    assert get(c, "hip:8") == 0


@pytest.mark.parametrize("body", [{"key": None}, {"key": None, "prev": None}, {"key": None, "prev": "jupiter"},
                                  {"key": None, "prev": "hip:0"}, {"prev": "hip:1"}])
def test_cancel_needs_valid_prev_and_explicit_null(client_no_model, body):
    assert client_no_model.post("/my-star", json=body).status_code == 422  # key를 빠뜨리면 그만두기가 아님


def test_cancel_no_db_is_503(clock):
    c = TestClient(create_app(None, load_model=False, database_url=lambda: None, clock=clock))
    r = c.post("/my-star", json={"key": None, "prev": "hip:1"})
    assert r.status_code == 503 and r.json()["detail"] == {"code": "db_unavailable"}
