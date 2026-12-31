#!/usr/bin/env bash
# 완료 판정용 검사 한 번에: Python 테스트 + web 빌드. Docker가 필요 없다 (AGENTS.md 테스트 규칙).
# 로컬·euclid·GitHub Actions(ci.yml)가 모두 이 스크립트 하나를 실행한다.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== Python: uv sync (uv.lock 그대로, 학습 의존성 포함) =="
uv sync --locked --group train  # 학습 계약 테스트(training/tests)에 scikit-learn·skl2onnx가 필요

echo "== Python: pytest =="
uv run pytest -q

echo "== web: npm ci + build =="
(cd web && npm ci --no-audit --no-fund && npm run build)

echo "== check.sh 통과 =="
