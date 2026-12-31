"""#195 room /metrics 계약: 동시 접속·입장·머문 시간·끊김을 숫자로만. sid·IP는 지표에 남지 않음."""
import re

import pytest
from starlette.testclient import TestClient

from room import main as room
from room.metrics import RoomMetrics, leave_kind

WS_PATH = "/socket.io/?EIO=4&transport=websocket"
WS_HEADERS = {"Upgrade": "websocket", "Connection": "Upgrade"}


def value(text: str, name: str) -> float:
    m = re.search(rf"^{re.escape(name)} ([0-9.e+-]+)$", text, re.M)
    return float(m.group(1)) if m else 0.0


@pytest.fixture
def client():
    with TestClient(room.app) as c:
        yield c


def test_입장하면_동시_접속_입장_수가_늘고_나가면_머문_시간이_남음(client):
    before = client.get("/metrics").text
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as ws:
        ws.receive_text()
        ws.send_text("40")
        assert ws.receive_text().startswith("40")
        during = client.get("/metrics").text
        assert value(during, "dalmeong_room_clients") == 1
        assert value(during, "dalmeong_room_joins_total") == value(before, "dalmeong_room_joins_total") + 1
        ws.send_text("41")  # 사용자가 나감
    after = client.get("/metrics")
    assert after.headers["content-type"].startswith("text/plain")
    assert value(after.text, "dalmeong_room_clients") == 0
    assert value(after.text, "dalmeong_room_stay_seconds_count") == value(before, "dalmeong_room_stay_seconds_count") + 1
    assert value(after.text, 'dalmeong_room_leaves_total{kind="normal"}') >= 1


def test_지표에_sid나_주소가_남지_않음(client):
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as ws:
        opened = ws.receive_text()
        sid = opened.split('"sid":"')[1].split('"')[0]
        ws.send_text("40")
        ws.receive_text()
        text = client.get("/metrics").text
    assert sid not in text and "testclient" not in text.lower() and "127.0.0.1" not in text


def test_머문_시간_구간과_끊김_종류():
    m = RoomMetrics(clients=lambda: 3)
    m.joined("a", 0.0)
    m.joined("b", 0.0)
    m.left("a", 200.0, "client disconnect")
    m.left("b", 4000.0, "ping timeout")
    m.left("zz", 10.0, "client disconnect")  # 입장 못 한 연결은 세지 않음
    text = m.render().decode()
    assert value(text, "dalmeong_room_clients") == 3
    assert value(text, 'dalmeong_room_stay_seconds_bucket{le="300.0"}') == 1  # 200초 → 5분 안
    assert value(text, 'dalmeong_room_stay_seconds_bucket{le="3600.0"}') == 1  # 4000초는 60분 넘음
    assert value(text, "dalmeong_room_stay_seconds_count") == 2
    assert value(text, 'dalmeong_room_leaves_total{kind="dropped"}') == 1
    assert value(text, 'dalmeong_room_leaves_total{kind="normal"}') == 1


def test_끊긴_이유_묶기():
    assert leave_kind("client disconnect") == "normal"
    assert leave_kind("server disconnect") == "server"
    assert leave_kind("transport error") == "dropped" and leave_kind("ping timeout") == "dropped"
    assert leave_kind(None) == "normal"
