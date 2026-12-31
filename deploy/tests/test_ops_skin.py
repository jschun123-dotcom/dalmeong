"""운영 화면 스킨(#195 개편)과 대시보드가 서로 맞는지. 실제 조회는 CI stack_check.sh가 Grafana에 돌려 본다.

규칙: 그래프 칸의 패널 id는 대시보드에 있고 그 패널은 그래프(timeseries), 사람 결정의 여섯 그래프·네 상태등,
#310 개편의 지금 칸(접속 인원·배포 버전·디스크)·모델 칸 넷, 화면이 읽는 조회 이름은 queries.json에 다 있음,
DB 식은 읽기만(SELECT), 바깥으로 요청하는 주소 없음(SVG 이름공간만).
"""

import json
import re
from pathlib import Path

DEPLOY = Path(__file__).resolve().parents[1]
SKIN = DEPLOY / "ops/skin"
HTML = (SKIN / "index.html").read_text(encoding="utf-8")
OPS_JS = (SKIN / "ops.js").read_text(encoding="utf-8")
QUERIES = json.loads((SKIN / "queries.json").read_text(encoding="utf-8"))
PANELS = {p["id"]: p for p in json.loads((DEPLOY / "ops/grafana/dashboards/dalmeong-ops.json").read_text(encoding="utf-8"))["panels"]}


def test_그래프_칸은_대시보드의_그래프_패널():
    ids = [int(x) for x in re.findall(r'class="[^"]*\bgraph\b[^"]*" data-panel="(\d+)"', HTML)]
    assert len(ids) == 6 and len(set(ids)) == 6
    for i in ids:
        assert PANELS[i]["type"] == "timeseries", i
    titles = {PANELS[i]["title"] for i in ids}
    assert titles == {"응답 시간", "오류율", "예보 오차", "수집 지연", "CPU", "메모리"}  # 사람 11/22 아래 그래프


def test_상태등_넷과_지금_칸과_모델_칸():
    assert re.findall(r'data-light="(\w+)"', HTML) == ["service", "collect", "forecast", "deploy"]
    # #310: 큰 숫자 줄은 접속 인원·배포 버전(+ 디스크), 지금 모델·재학습은 모델 칸(관측소 /api/observatory)으로 옮김
    assert [n for n in re.findall(r'<b data-num="(\w+)"', HTML)] == ["clients", "app"]
    assert re.findall(r'data-model="(\w+)"', HTML) == ["modelNow", "retrain", "events", "kp"]
    for name in ["서비스", "관측 수집", "예보", "배포", "접속 인원", "배포 버전", "디스크", "오늘 흐름",
                 "지금 모델", "재학습 기록", "승격·롤백 시점", "예보 Kp 대 실제 Kp"]:
        assert name in HTML, name


def test_화면이_읽는_조회는_queries에_다_있고_DB는_읽기만():
    used = set(re.findall(r"res\.(\w+)", HTML + OPS_JS))
    assert used <= set(QUERIES), used - set(QUERIES)
    for ref, q in QUERIES.items():
        if ref == "_":
            continue
        assert q["ds"] in ("prom", "db"), ref
        if q["ds"] == "db":
            assert re.match(r"(?is)^\s*select\b", q["sql"]) and ";" not in q["sql"], ref
            assert not re.search(r"(?i)\b(insert|update|delete|drop|alter|create|grant)\b", q["sql"]), ref


def test_바깥으로_요청하는_주소_없음():
    # #310: 은하수 사진 바탕(출처 링크)을 빼고 남색 바탕. 남는 것은 SVG 이름공간(요청하지 않는 이름표)뿐
    outside = set(re.findall(r"""https?://[^"'`\s)]+""", HTML + OPS_JS))
    assert outside <= {"http://www.w3.org/2000/svg"}


def test_CI_조회_확인은_화면과_같은_원본별_묶음():
    """PR #261 세 번째 검토 ①: 화면(ops.js dsQueryBodies)은 데이터 원본마다 한 요청. CI도 같은 묶음을 보내야
    원본을 섞는 잘못을 잡는다(식을 하나씩 보내면 못 잡음)."""
    check = (DEPLOY / "stack_check.sh").read_text(encoding="utf-8")
    assert '"queries": group' in check and '"queries": [one]' not in check
    assert {q["ds"] for k, q in QUERIES.items() if k != "_"} <= {"prom", "db"}  # 두 묶음 밖의 원본 없음
    assert 'groups = { prom: [], db: [] }' in OPS_JS
