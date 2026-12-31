# 게이트 따라 쓰기 (이슈 #17) — 파이썬을 몰라도 보면서 입력할 수 있게

> 이 문서는 **보면서 직접 입력하기 위한 설명서**다. 복사·붙여넣기보다 한 줄씩 쳐 보면서 설명을 읽는 것을 권한다(발표에서 직접 설명해야 하는 코드라서).
> **11/20 갱신(Codex 검토 반영, PR #127)**: 3-3의 `le`가 6자리 반올림 → **계산 오차(1e-9)만 흡수**로 바뀌었고(1.7000004 같은 실제 초과는 실패), 판정 전에 **입력 형식 검사 `validate()`**(first_model은 true/false, 오차는 0 이상의 유한한 숫자, 블록 수는 정수 — 틀리면 종료 코드 2)가 더해졌다. 최신 코드는 PR #127의 `training/gate.py`.
> 규칙 근거: `docs/ARCHITECTURE.md` 5-2, 결정 007, 이슈 #17. 입력 형식: PR #82 `training/retrain.py`.

---

## 0. 어디서 작업하나

| 무엇 | 위치 |
|---|---|
| 작업 폴더 | `<작업 폴더>` (이미 만들어 둠, 브랜치 `feat/17-gate`) |
| 새로 만들 파일 1 | `training\gate.py` — 판정 코드 |
| 새로 만들 파일 2 | `training\tests\test_gate.py` — 테스트 |

**여는 법**: VS Code → File → Open Folder → `<작업 폴더>`. 왼쪽 파일 목록에서 `training` 폴더에 마우스 오른쪽 → New File → `gate.py`.

**왜 따로 폴더인가**: 총괄 폴더(`jsc-mp5`)는 기록용 main이라 건드리지 않는다. `git worktree`로 같은 저장소를 다른 폴더에 하나 더 펼쳐 놓은 것이다.

---

## 1. 게이트가 하는 일 (먼저 그림으로)

```
eval.json (학습 결과 점수)  →  gate.py  →  합격/불합격 + 이유  →  종료 코드 0 또는 1
                                                                  ↓
                                         재학습 코드(#23)가 0일 때만 모델을 서비스에 올림
```

eval.json은 이렇게 생겼다 (재학습 코드가 만들어 줌):

```json
{
  "first_model": false,
  "candidate":   {"rmse": 0.74, "storm_rmse": 1.60, "storm_blocks": 409},
  "current":     {"rmse": 0.75, "storm_rmse": 1.62, "storm_blocks": 409},
  "persistence": {"rmse": 0.86, "storm_rmse": 1.90, "storm_blocks": 409}
}
```

- `candidate` = 새로 학습한 모델, `current` = 지금 서비스 중인 모델, `persistence` = "직전 값을 그대로 쓰는" 아주 단순한 방법(기준선)
- `rmse` = 평균 오차(작을수록 좋음), `storm_rmse` = 폭풍(Kp 5 이상) 때만의 오차, `storm_blocks` = 폭풍 시험 자료 개수
- 첫 모델이면 `first_model: true`, `current: null`

---

## 2. 알아야 할 파이썬 다섯 가지 (이것만 알면 됨)

| 문법 | 뜻 | 예 |
|---|---|---|
| `x = 0.01` | 변수에 값 넣기 | `G3_CAP = 1.70` |
| `d["키"]` | 딕셔너리(이름표 붙은 상자)에서 값 꺼내기 | `ev["candidate"]["rmse"]` → 0.74 |
| `def 이름(입력):` + 들여쓰기 | 함수 만들기. **들여쓰기(스페이스 4칸)가 문법**이다 | 아래 코드 |
| `if 조건:` / `else:` | 조건에 따라 다르게 | `if a < b:` |
| `return 값` | 함수가 결과를 돌려줌 | `return {"id": "G1", ...}` |

- `#` 뒤는 설명(주석)이라 실행되지 않는다. `"""..."""`도 설명이다.
- `f"{a:.3f} < {b:.3f}"`는 숫자를 소수 셋째 자리까지 글자로 넣는 방법(f-문자열).

---

## 3. `training/gate.py` — 덩어리별로

### 3-1. 맨 위 설명과 불러오기

```python
"""게이트: 새 모델을 서비스에 올려도 되는지 판정한다 (ARCHITECTURE 5-2, 결정 007, 이슈 #17).

실행: python -m training.gate eval.json
출력: {"pass": bool, "checks": [{"id": "G1", "pass": bool, "reason": str}, ...]}
종료 코드: 0 합격 / 1 불합격 / 2 입력 오류
"""
import json
import sys
from pathlib import Path
```

- **무엇**: 파일 설명 + 필요한 도구 세 개 불러오기
  - `json`: eval.json 글자를 파이썬 딕셔너리로 바꾸고, 결과를 다시 글자로 출력
  - `sys`: 명령줄에서 받은 파일 이름(`sys.argv`)과 종료 코드(`sys.exit`)
  - `Path`: 파일 경로를 다루고 읽기
- **왜**: 셋 다 파이썬 기본 도구라 설치가 필요 없다(의존성 추가 없음 → `uv.lock` 안 바뀜).

### 3-2. 숫자 네 개를 맨 위에

```python
G2_MARGIN = 0.01        # 운영 모델보다 이만큼까지는 나빠져도 됨
G3_MARGIN = 0.03        # 폭풍 오차: 운영 모델보다 이만큼까지
G3_CAP = 1.70           # 폭풍 오차 고정 상한 (결정 007 고침)
MIN_STORM_BLOCKS = 400  # 폭풍 자료가 이보다 적으면 판정하지 않고 실패
```

- **왜 맨 위에 모으나**: 기준 숫자가 코드 여기저기 흩어져 있으면 바꿀 때 하나를 빼먹는다. 발표에서도 "합격 기준 숫자는 이 네 개"라고 한 화면에 보여 줄 수 있다.
- **왜 이 숫자인가**: 53번 재학습 백테스트로 정했다(결정 007). 1.70은 폭풍 오차가 조금씩 나빠지는 것을 막는 바닥 기준.
- 이름을 대문자로 쓰는 것은 "바뀌지 않는 값(상수)"이라는 파이썬 관습.

### 3-3. 소수점 함정을 피하는 비교 함수

```python
def le(a, b):
    """a <= b 를 소수 여섯째 자리까지 맞춰서 비교한다."""
    return round(a, 6) <= round(b, 6)
```

- **무엇**: "a가 b보다 작거나 같다"를 확인.
- **왜 필요한가**: 컴퓨터는 0.75 + 0.01을 `0.7600000000000001`로 계산할 수 있다. 그러면 "운영 모델 + 0.01과 딱 같은 0.76"이 **불합격**으로 잘못 나온다. `round(값, 6)`으로 양쪽을 여섯째 자리까지 맞추면 이 오차가 사라진다.
- **발표 질문 대비**: "경계값을 왜 테스트했나?" → 이런 소수점 오차를 잡으려고.

### 3-4. G1 — 기준선보다 나아야

```python
def g1(ev):
    c = ev["candidate"]["rmse"]
    p = ev["persistence"]["rmse"]
    ok = c < p
    return {"id": "G1", "pass": ok, "reason": f"후보 {c:.3f} < 기준선 {p:.3f}"}
```

- **무엇**: 새 모델 오차(`c`)가 단순한 방법(`p`)보다 **작으면** 통과.
- **왜 `<`이고 `le`가 아닌가**: 같으면 모델을 쓸 이유가 없다("단순한 방법보다 나아야 한다"). 그래서 같으면 실패.
- `ok`는 True(참) 또는 False(거짓)가 된다. 결과는 **이름표 세 개짜리 딕셔너리**로 돌려준다: 어떤 기준(id), 통과했나(pass), 왜(reason).

### 3-5. G2 — 지금 모델보다 많이 나빠지면 안 됨

```python
def g2(ev):
    if ev["first_model"]:
        return {"id": "G2", "pass": True, "reason": "첫 모델: 비교할 운영 모델이 없어 건너뜀"}
    c = ev["candidate"]["rmse"]
    cur = ev["current"]["rmse"]
    ok = le(c, cur + G2_MARGIN)
    return {"id": "G2", "pass": ok, "reason": f"후보 {c:.3f} <= 운영 {cur:.3f} + {G2_MARGIN}"}
```

- **무엇**: 새 모델 오차가 운영 모델 오차 + 0.01 **이하**면 통과.
- **왜 0.01만큼 봐주나**: 매일 학습하면 우연히 아주 조금 나빠질 수 있다. 너무 빡빡하면 좋은 모델도 영영 못 올라간다.
- **왜 첫 모델은 건너뛰나**: 처음엔 비교할 운영 모델이 없다(`current`가 null). 건너뛴 것도 "통과"로 기록해야 전체 판정이 막히지 않는다.
- **강의보다 개선한 점**: 강의 게이트는 기준선과 고정값만 봤다. 지금 서비스 중인 모델과 비교하는 G2가 우리가 더한 것.

### 3-6. G3 — 폭풍 때 오차

```python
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
```

- **무엇**: 세 가지를 차례로 본다.
  1. 폭풍 자료가 400개 미만이면 **바로 실패** — 표본이 적으면 오차 숫자를 믿을 수 없다.
  2. 폭풍 오차가 상한 1.70 이하인가.
  3. 첫 모델이 아니면, 운영 모델 폭풍 오차 + 0.03 이하인가도. `ok and ...`는 "둘 다 참이어야 참".
- **왜 폭풍만 따로 보나**: 사전 실험에서 평소엔 잘 맞는데 폭풍 때 오차가 컸다. 평균만 보면 이 약점이 가려진다. 오로라·우주 날씨는 폭풍 때가 가장 중요하다.
- `reason += ...`는 설명 글 뒤에 이어 붙이기.

### 3-7. 셋을 묶어 최종 판정

```python
def judge(ev):
    checks = [g1(ev), g2(ev), g3(ev)]
    passed = all(c["pass"] for c in checks)
    return {"pass": passed, "checks": checks}
```

- **무엇**: 세 결과를 목록(`[...]`)에 담고, **모두 통과일 때만** 합격.
- `all(...)`은 "목록 안이 전부 참인가". `c["pass"] for c in checks`는 "checks의 각 c에서 pass만 뽑아" 라는 뜻.
- **왜 하나라도 떨어지면 불합격인가**: 나쁜 모델이 자동으로 서비스에 올라가는 것을 막는 문이기 때문.
- G4(parity, 배포할 이미지가 같은 답을 내는지)는 여기서 하지 않는다 — #23 재학습 코드가 따로 확인(이슈 #17 "이번에 안 하는 것").

### 3-8. 실행 입구 — 파일 읽고, 출력하고, 종료 코드

```python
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
```

- **무엇**:
  - `sys.argv[1:]` = 명령줄에서 받은 것들(`python -m training.gate eval.json`의 `eval.json`). `argv`를 따로 받을 수 있게 한 것은 **테스트에서 파일 이름을 직접 넣기 위해서**.
  - `Path(...).read_text(...)` → 파일 글자 읽기, `json.loads` → 딕셔너리로.
  - `try:` 안에서 문제가 생기면 `except` 로 간다: 파일 이름이 없음(IndexError), 파일이 없음(OSError), JSON이 깨짐(ValueError), 키가 빠짐(KeyError), 값이 null(TypeError) → **종료 코드 2**(입력 오류).
  - 결과를 JSON 글자로 출력(`ensure_ascii=False`는 한글을 그대로 보이게).
  - 합격이면 0, 불합격이면 1.
- **왜 종료 코드인가**: 강의 `validate_model.py`와 같은 방식. 재학습 코드(#23)와 GitHub Actions는 프로그램이 0으로 끝났는지만 보고 다음 단계(승격)를 할지 정한다. 1 또는 2면 멈춘다.
- **왜 오류는 2로 따로**: "모델이 나빠서 불합격(1)"과 "입력이 이상해서 판정 못 함(2)"을 구분해야 기록을 보고 원인을 안다.
- 맨 아래 두 줄은 "이 파일을 직접 실행했을 때만 main을 돌려라"는 파이썬 관습.

---

## 4. `training/tests/test_gate.py` — 테스트

### 4-1. 불러오기와 가짜 eval.json 만드는 도우미

```python
"""게이트 계약 테스트 — 기대값은 규칙(ARCHITECTURE 5-2, 결정 007)에서 계산한다."""
import json

from training import gate


def ev(cand_rmse=0.74, cand_storm=1.60, storm_blocks=409,
       cur_rmse=0.75, cur_storm=1.62, pers_rmse=0.86, first=False):
    def s(r, st):
        return {"rmse": r, "storm_rmse": st, "storm_blocks": storm_blocks}
    return {
        "first_model": first,
        "candidate": s(cand_rmse, cand_storm),
        "current": None if first else s(cur_rmse, cur_storm),
        "persistence": s(pers_rmse, 1.90),
    }


def check(result, gid):
    return next(c for c in result["checks"] if c["id"] == gid)
```

- **무엇**: `ev(...)`는 기본값이 "모두 합격"인 가짜 eval.json을 만든다. 테스트마다 **바꾸고 싶은 숫자 하나만** 넣으면 된다(예: `ev(storm_blocks=399)`).
- `check(결과, "G2")`는 결과에서 G2 항목만 꺼낸다.
- **왜 도우미를 두나**: 테스트마다 딕셔너리를 통째로 쓰면 길고 실수하기 쉽다.

### 4-2. 테스트들 — 함수 이름이 `test_`로 시작하면 pytest가 알아서 돌린다

```python
def test_all_pass():
    r = gate.judge(ev())
    assert r["pass"] is True


def test_g1_equal_to_persistence_fails():
    assert check(gate.judge(ev(cand_rmse=0.86, pers_rmse=0.86, cur_rmse=0.90)), "G1")["pass"] is False


def test_g2_exactly_plus_001_passes():
    assert check(gate.judge(ev(cand_rmse=0.76, cur_rmse=0.75)), "G2")["pass"] is True


def test_g2_over_plus_001_fails():
    assert check(gate.judge(ev(cand_rmse=0.7601, cur_rmse=0.75)), "G2")["pass"] is False


def test_g3_exactly_plus_003_passes():
    assert check(gate.judge(ev(cand_storm=1.65, cur_storm=1.62)), "G3")["pass"] is True


def test_g3_over_plus_003_fails():
    assert check(gate.judge(ev(cand_storm=1.6501, cur_storm=1.62)), "G3")["pass"] is False


def test_g3_exactly_cap_passes():
    assert check(gate.judge(ev(cand_storm=1.70, cur_storm=1.69)), "G3")["pass"] is True


def test_g3_over_cap_fails():
    assert check(gate.judge(ev(cand_storm=1.7001, cur_storm=1.69)), "G3")["pass"] is False


def test_g3_399_blocks_fails():
    assert gate.judge(ev(storm_blocks=399))["pass"] is False


def test_g3_400_blocks_is_judged():
    assert check(gate.judge(ev(storm_blocks=400)), "G3")["pass"] is True


def test_first_model_skips_g2_and_uses_cap_only():
    assert gate.judge(ev(first=True, cand_storm=1.70))["pass"] is True


def test_first_model_over_cap_fails():
    assert gate.judge(ev(first=True, cand_storm=1.71))["pass"] is False


def test_first_model_still_needs_g1():
    assert gate.judge(ev(first=True, cand_rmse=0.90, pers_rmse=0.86))["pass"] is False
```

- `assert 조건` = "이 조건이 참이어야 한다". 거짓이면 테스트 실패.
- **왜 이 숫자들인가 (경계값)**: 규칙의 **딱 그 값**과 **아주 조금 넘는 값**을 짝으로 본다. 예: 운영 0.75 + 0.01 = 0.76 → 0.76은 통과, 0.7601은 실패. 경계에서 `<`와 `<=`를 헷갈리면 바로 걸린다. 이슈 #17의 완료 조건이 이 경계값 테스트다.
- 1.65(=1.62+0.03)가 `le` 없이 그냥 `<=`로 비교하면 소수점 오차로 실패할 수 있다 → 3-3의 이유를 테스트가 증명한다.

### 4-3. 실행 입구(종료 코드) 테스트

```python
def write(tmp_path, data):
    p = tmp_path / "eval.json"
    p.write_text(json.dumps(data), encoding="utf-8")
    return p


def test_main_exit_0_on_pass(tmp_path):
    assert gate.main([str(write(tmp_path, ev()))]) == 0


def test_main_exit_1_on_fail(tmp_path):
    assert gate.main([str(write(tmp_path, ev(storm_blocks=10)))]) == 1


def test_main_exit_2_on_missing_file(tmp_path):
    assert gate.main([str(tmp_path / "없음.json")]) == 2


def test_main_exit_2_on_missing_key(tmp_path):
    bad = ev()
    del bad["candidate"]
    assert gate.main([str(write(tmp_path, bad))]) == 2
```

- `tmp_path`는 pytest가 테스트마다 만들어 주는 **임시 폴더**(끝나면 지워짐). 함수 입력에 이름만 쓰면 pytest가 넣어 준다.
- **왜**: 재학습 코드(#23)는 종료 코드만 보고 승격을 정하므로, 0·1·2가 정확히 나오는 것이 계약이다.

---

## 5. 돌려 보기 (PowerShell, 작업 폴더에서)

```
cd <작업 폴더>
uv run pytest training/tests/test_gate.py -q
```

- 성공하면 `17 passed` 같은 줄이 나온다. 실패하면 어느 테스트가 어떤 값으로 틀렸는지 나온다 → 그 부분을 이 문서와 비교.
- 흔한 실수: **들여쓰기**(스페이스 4칸)가 어긋남(`IndentationError`), 콜론(`:`) 빠짐, 따옴표 짝 안 맞음, `"키"` 철자 다름(`KeyError`).

**대표 버그 넣어 보기(AGENTS 규칙)**: 테스트가 정말 잡는지 확인하려고, G1의 `<`를 `<=`로 잠깐 바꿔 다시 돌린다 → `test_g1_equal_to_persistence_fails`가 실패해야 정상. 확인 후 되돌리고 `git diff`로 원래대로인지 본다.

직접 한 번 실행해 보기:
```
uv run python -c "import json; json.dump({'first_model': True, 'candidate': {'rmse': 0.74, 'storm_rmse': 1.6, 'storm_blocks': 409}, 'current': None, 'persistence': {'rmse': 0.86, 'storm_rmse': 1.9, 'storm_blocks': 409}}, open('eval_test.json', 'w'))"
uv run python -m training.gate eval_test.json
echo $LASTEXITCODE
del eval_test.json
```
→ 결과 JSON과 `0`이 보이면 성공.

## 6. 올리기

```
git add training/gate.py training/tests/test_gate.py
git commit -m "게이트: G1~G3 판정과 경계값 테스트 (#17)"
git push -u origin feat/17-gate
```
PR은 총괄에게 "게이트 PR 올려 줘"라고 하면 템플릿대로 올리고 Codex 검토를 맡긴다.

## 7. 발표에서 설명할 세 줄
1. "새 모델은 세 문을 모두 통과해야 서비스에 올라갑니다: 단순한 방법보다 낫고(G1), 지금 모델보다 크게 나빠지지 않고(G2), 폭풍 때도 충분히 맞아야(G3) 합니다."
2. "강의 게이트에 지금 모델과의 비교(G2)와 폭풍 따로 보기(G3)를 더했습니다. 숫자는 53번 재학습 실험으로 정했습니다."
3. "경계값을 테스트해서 0.75+0.01 같은 소수점 오차 때문에 정상 모델이 떨어지는 문제를 막았습니다."
