"""운영 대시보드 식(#195)이 promtool 시험(deploy/tests/promql)이 확인한 식과 같은지. promtool 자체는 CI의 stack_check.sh가 돌린다."""
import json
import re
from pathlib import Path

DEPLOY = Path(__file__).resolve().parents[1]
DASHBOARD = DEPLOY / "ops/grafana/dashboards/dalmeong-ops.json"
PROMQL = Path(__file__).parent / "promql"


def _panel_expr(title: str) -> str:
    panels = json.loads(DASHBOARD.read_text(encoding="utf-8"))["panels"]
    [p] = [p for p in panels if p["title"] == title]
    [t] = p["targets"]
    return t["expr"]


def test_오류_비율_칸의_식은_promtool이_세_경우를_확인한_그_식():
    text = (PROMQL / "api_error_ratio_test.yml").read_text(encoding="utf-8")
    exprs = set(re.findall(r"^\s*- expr: (.+)$", text, re.M))
    assert exprs == {_panel_expr("오류율")}
