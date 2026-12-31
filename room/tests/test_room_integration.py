"""room 통합 검사: 실제 Uvicorn 서버를 127.0.0.1 임의 포트에 띄우고 socket.io 클라이언트로 붙는다.

기본 pytest에서는 빠진다(pyproject의 addopts `-m "not integration"`). 실행: `uv run pytest -m integration`
TCP 포트를 열 수 있는 환경에서만 돈다. 계약 자체는 test_room.py(서버 없이)가 검증하고,
여기서는 실제 서버·실제 WebSocket 전송에서도 같은 동작인지만 본다.
"""
import socket
import threading
import time

import httpx
import pytest
import socketio
import uvicorn

from room import main as room

pytestmark = pytest.mark.integration


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def base_url():
    port = _free_port()
    server = uvicorn.Server(uvicorn.Config(room.app, host="127.0.0.1", port=port, log_level="warning"))
    t = threading.Thread(target=server.run, daemon=True)
    t.start()
    url = f"http://127.0.0.1:{port}"
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    yield url
    server.should_exit = True
    t.join(timeout=5)


def _clients(url) -> int:
    return httpx.get(f"{url}/health").json()["clients"]


def _wait_clients(url, expected, timeout=3.0) -> int:
    end = time.time() + timeout
    while time.time() < end:
        n = _clients(url)
        if n == expected:
            return n
        time.sleep(0.05)
    return _clients(url)


def test_health_shape(base_url):
    r = httpx.get(f"{base_url}/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["max_clients"] == 30
    assert isinstance(body["clients"], int)


def test_connect_and_disconnect_change_count(base_url):
    before = _clients(base_url)
    c = socketio.SimpleClient()
    c.connect(base_url, transports=["websocket"])
    assert _wait_clients(base_url, before + 1) == before + 1
    c.disconnect()
    assert _wait_clients(base_url, before) == before


def test_connection_refused_when_full(base_url, monkeypatch):
    monkeypatch.setattr(room, "MAX_CLIENTS", 1)
    first = socketio.SimpleClient()
    first.connect(base_url, transports=["websocket"])
    second = socketio.SimpleClient()
    with pytest.raises(socketio.exceptions.ConnectionError):
        second.connect(base_url, transports=["websocket"])
    first.disconnect()


def test_unknown_path_is_404(base_url):
    assert httpx.get(f"{base_url}/nope").status_code == 404
