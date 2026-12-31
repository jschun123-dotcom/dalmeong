"""운영 지표 컨테이너의 연결 범위(#195, ARCHITECTURE 9절 '어떤 컨테이너에도 배포 파일을 마운트하지 않음', Codex 0c42e1d ⑤).

node-exporter에는 호스트 경로를 하나도 연결하지 않는다: 이름 있는 볼륨 두 개(디스크 재는 빈 볼륨·수집기 지표 파일)만, 읽기 전용.
실제 컨테이너의 연결 목록과 지표가 나오는지는 CI의 stack_check.sh가 docker inspect·Prometheus로 확인한다.
"""
import json
import re
from pathlib import Path

DEPLOY = Path(__file__).resolve().parents[1]


def _service_block(name: str) -> str:
    text = (DEPLOY / "compose.yml").read_text(encoding="utf-8")
    m = re.search(rf"^  {re.escape(name)}:\n(.*?)(?=^  \S|^\S)", text, re.M | re.S)
    assert m, name
    return m.group(1)


def _volumes(block: str) -> list[str]:
    m = re.search(r"^    volumes:\n((?:      - .*\n)+)", block, re.M)
    return [ln.strip()[2:].split("#")[0].strip() for ln in m.group(1).splitlines()] if m else []


def test_node_exporter는_호스트_경로_없이_이름_있는_볼륨만_읽기_전용으로():
    block = _service_block("node-exporter")
    vols = _volumes(block)
    assert vols == ["disk-probe:/rootdisk:ro", "collector-state:/collector-state:ro"]
    assert "pid:" not in block and "privileged" not in block and "network_mode" not in block
    assert "rootfs" not in block  # 호스트 / 를 가리키는 설정 없음


def test_디스크_칸은_빈_볼륨을_붙인_자리를_잰다():
    panels = json.loads((DEPLOY / "ops/grafana/dashboards/dalmeong-ops.json").read_text(encoding="utf-8"))["panels"]
    [disk] = [p for p in panels if p["title"] == "디스크"]
    mounts = {m for t in disk["targets"] for m in re.findall(r'mountpoint="([^"]+)"', t["expr"])}
    assert mounts == {"/rootdisk"}
