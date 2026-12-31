"""게이트: 새 모델을 서비스에 올려도 되는지 판정한다 (ARCHITECTURE 5-2, 결정 007, 이슈 #17).

실행: python -m training.gate eval.json
출력: {"pass": bool, "checks": [{"id": "G1", "pass": bool, "reason": str}, ...]}
종료 코드: 0 합격 / 1 불합격 / 2 입력 오류
"""
import json
import math
import sys
from pathlib import Path

G2_MARGIN = 0.01        # 운영 모델보다 이만큼까지는 나빠져도 됨
G3_MARGIN = 0.03        # 폭풍 오차: 운영 모델보다 이만큼까지
G3_CAP = 1.70           # 폭풍 오차 고정 상한 (결정 007 고침)
MIN_STORM_BLOCKS = 400  # 폭풍 자료가 이보다 적으면 판정하지 않고 실패

EPS = 1e-9  # 계산 오차만 흡수(0.75+0.01=0.7600000000000001). 1.7000004 같은 실제 초과는 그대로 실패


def le(a, b):
    """a <= b. 컴퓨터 소수 계산 오차(1e-9 이하)만 같다고 본다."""
    return a <= b + EPS


def validate(ev):
    """입력 형식 검사. 틀리면 ValueError → 종료 코드 2(판정하지 않음)."""
    if not isinstance(ev.get("first_model"), bool):
        raise ValueError("first_model은 true/false여야 함")
    names = ["candidate", "persistence"] + ([] if ev["first_model"] else ["current"])
    for name in names:
        m = ev[name]
        if not isinstance(m, dict):
            raise ValueError(f"{name}이 비어 있음")
        for key in ("rmse", "storm_rmse"):
            v = m[key]
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0:
                raise ValueError(f"{name}.{key}는 0 이상의 유한한 숫자여야 함")
        n = m["storm_blocks"]
        if isinstance(n, bool) or not isinstance(n, int) or n < 0:
            raise ValueError(f"{name}.storm_blocks는 0 이상의 정수여야 함")

def g1(ev):
    c = ev["candidate"]["rmse"]
    p = ev["persistence"]["rmse"]
    ok = c < p
    return {"id": "G1", "pass": ok, "reason": f"후보 {c:.3f} < 기준선 {p:.3f}"}

def g2(ev):
    if ev["first_model"]:
        return {"id": "G2", "pass": True, "reason": "첫 모델: 비교할 운영 모델이 없어 건너뜀"}
    c = ev["candidate"]["rmse"]
    cur = ev["current"]["rmse"]
    ok = le(c, cur + G2_MARGIN)
    return {"id": "G2", "pass": ok, "reason": f"후보 {c:.3f} <= 운영 {cur:.3f} + {G2_MARGIN}"}

def g3(ev):
    cand = ev["candidate"]
    n = cand["storm_blocks"]
    s = cand["storm_rmse"]
    if n < MIN_STORM_BLOCKS:
        return {"id": "G3", "pass": False, "reason": f"폭풍 자료 {n}개 < {MIN_STORM_BLOCKS}개: 판정 불가"}
    ok = le(s, G3_CAP)
    reason = f"폭풍 {s:.3f} <= 상한 {G3_CAP}"
    if not ev["first_model"]:
        cur_s = ev["current"]["storm_rmse"]
        ok = ok and le(s, cur_s + G3_MARGIN)
        reason += f", 운영 {cur_s:.3f} + {G3_MARGIN}"
    return {"id": "G3", "pass": ok, "reason": reason}

def judge(ev):
    validate(ev)
    checks = [g1(ev), g2(ev), g3(ev)]
    passed = all(c["pass"] for c in checks)
    return {"pass": passed, "checks": checks}

def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    try:
        ev = json.loads(Path(args[0]).read_text(encoding="utf-8"))
        result = judge(ev)
    except (IndexError, OSError, ValueError, KeyError, TypeError) as e:
        print(json.dumps({"pass": False, "error": str(e)}, ensure_ascii=False))
        return 2
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result["pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
