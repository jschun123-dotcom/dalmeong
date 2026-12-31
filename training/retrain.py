"""매일 재학습 한 번: 새 표본 확인 → 학습 → 같은 시험 행으로 평가 → 게이트 → parity → model.json (이슈 #23, ARCH 5).

사용 (GitHub 러너의 train job, model.yml):
  uv run --group train python -m training.retrain --base base/features_targets.csv [--live live/live.csv]
      [--current current/] --version 2026-11-24-01 --out out/ (--api-image ghcr.io/…/api@sha256:… | --predict-url URL)
  --current 없음 = 첫 모델(부트스트랩, ARCH 5-5): 새 표본 확인을 하지 않고, 게이트는 첫 모델 규칙(G1·G3 상한, #17이 판단)
  --api-image = 실제 배포 중인 api 이미지에 후보 모델을 읽기 전용으로 붙여 띄우고 /predict로 parity(ARCH 5-3)
  --out 폴더는 비어 있어야 한다(지난 실행의 model.json이 남아 '합격 카드'로 오해되지 않게)

결과는 out/result.json의 outcome 하나로 낸다(정상 결과는 모두 종료 코드 0, 예외만 실패):
  no_new_samples  직전 학습 뒤 정답이 붙은 완전한 새 블록 < 4 → 학습 안 함 (ARCH 4-2)
  gate_failed     게이트(training/gate.py, 사람이 작성한 #17) 불합격(gate.status=failed) 또는 게이트 자체 오류(error)
                  → 승격 안 함, 운영 모델 유지
  parity_failed   sklearn·ONNX·api /predict 중 차이 ≥ 1e-4, 값이 유한하지 않거나 개수가 다름, api 확인을 못 함 → 승격 안 함
  promotable      모두 통과 → promote job이 model.onnx(이 해시)를 올린다
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from contextlib import contextmanager
from pathlib import Path

import numpy as np

from training import rules
from training.build_base import read_csv
from training.train import PARITY_TOL, fit, onnx_predict, scores, to_onnx

API_NAME = {"v": "speed_kms", "n": "density_cc", "bz_gsm": "bz_gsm_nt", "bt": "bt_nt", "kp_prev": "kp_prev"}
PREDICT_MAX_ROWS = 20_000  # /predict 한 번에 최대 (contracts-1A 2절)


def load(csv: Path) -> dict:
    d = read_csv(csv)
    X = np.column_stack([d[c] for c in rules.FEATURES]).astype(np.float32)
    y = d[rules.TARGET].astype(np.float32)
    return {"t": d["t"], "X": X, "y": y, "part": rules.split_of(d["t"]), "ok": rules.complete_rows(X, y)}


def new_blocks(live: dict | None, trained_until: np.datetime64 | None) -> int:
    """직전 학습의 마지막 블록보다 뒤에 있는, 입력 5개와 정답이 모두 있는 블록 수."""
    if live is None:
        return 0
    after = live["ok"] if trained_until is None else live["ok"] & (live["t"] > trained_until)
    return int(after.sum())


def training_rows(base: dict, live: dict | None) -> tuple[np.ndarray, np.ndarray, np.datetime64]:
    """학습 = 기반 묶음의 시험 구간 앞(t < 2020) 완전한 행 + 실시간 묶음의 완전한 행. 시험 구간은 절대 넣지 않는다."""
    m = base["ok"] & ((base["part"] == "train") | (base["part"] == "val"))
    Xs, ys, ts = [base["X"][m]], [base["y"][m]], [base["t"][m]]
    if live is not None:
        if (live["part"] == "test").any():
            raise ValueError("실시간 묶음에 고정 시험 구간(2020~2025) 행이 있음")
        Xs.append(live["X"][live["ok"]]), ys.append(live["y"][live["ok"]]), ts.append(live["t"][live["ok"]])
    return np.concatenate(Xs), np.concatenate(ys), np.concatenate(ts).max()


def split_spec(base_path: Path, base: dict, live_path: Path | None, live: dict | None) -> dict:
    """train.py split.json과 같은 분할 + 이번 실행의 입력 파일 sha256·행 수·시험/폭풍 블록."""
    def sha(p: Path) -> str:
        return hashlib.sha256(p.read_bytes()).hexdigest()

    test = base["ok"] & (base["part"] == "test")
    storm = test & rules.storm_rows(base["y"])
    return {"train": [str(rules.BASE_START), str(rules.TRAIN_END)], "val": [str(rules.TRAIN_END), str(rules.TEST_START)],
            "test": [str(rules.TEST_START), str(rules.TEST_END)], "range": "[시작, 끝) 예보 시각 t, UTC",
            "storm_kp": rules.STORM_KP, "test_rows": int(test.sum()),
            "storm_blocks": [str(t) for t in base["t"][storm].astype("datetime64[h]")],
            "inputs": {"base": {"file": base_path.name, "sha256": sha(base_path), "rows": int(len(base["t"]))},
                       "live": None if live is None else
                       {"file": live_path.name, "sha256": sha(live_path), "rows": int(len(live["t"])),
                        "complete_rows": int(live["ok"].sum())}}}


def evaluate(predict, base: dict) -> dict:
    """고정 시험 구간의 완전한 행(폭풍 = 그중 정답 Kp ≥ 5)으로 rmse·storm_rmse·storm_blocks."""
    m = base["ok"] & (base["part"] == "test")
    return scores(predict(base["X"][m]), base["y"][m])


GATE_CMD = [sys.executable, "-m", "training.gate"]


def run_gate(eval_path: Path, cmd: list[str] | None = None) -> dict:
    """게이트(training/gate.py, #17 — 사람이 쓴 것을 그대로 부른다. 판정 규칙은 여기서 정하지 않는다).
    계약: `python -m training.gate <eval.json>` → 표준 출력 JSON {"pass": bool, "checks": [...]}, 종료 코드 0 합격 / 1 불합격 / 2 입력 오류.
    합격(passed)은 **종료 코드 0과 JSON pass:true가 둘 다**일 때만, 불합격(failed)은 1과 pass:false가 둘 다일 때만.
    그 밖(깨진 JSON·pass 없음·둘이 어긋남·다른 종료 코드·시간 초과)은 게이트 자체 오류(error) → 승격 안 함(Codex #82 높음)."""
    try:
        p = subprocess.run([*(cmd or GATE_CMD), str(eval_path)], capture_output=True, text=True, timeout=300)
    except subprocess.TimeoutExpired:
        return {"status": "error", "pass": False, "exit_code": None, "detail": None, "reason": "게이트 시간 초과"}
    try:
        detail = json.loads(p.stdout)
    except ValueError:
        detail = None
    said = detail.get("pass") if isinstance(detail, dict) else None
    if p.returncode == 0 and said is True:
        status, reason = "passed", None
    elif p.returncode == 1 and said is False:
        status, reason = "failed", None
    else:
        status = "error"
        reason = f"게이트 결과가 이상함(종료 코드 {p.returncode}, pass={said!r}) → 승격 안 함"
    out = {"status": status, "pass": status == "passed", "exit_code": p.returncode,
           "detail": detail if detail is not None else {"stdout": p.stdout[-2000:]}, "stderr": p.stderr[-2000:]}
    if reason:
        out["reason"] = reason
    return out


def http_post(url: str, rows: list[dict]) -> list[float]:
    req = urllib.request.Request(url.rstrip("/") + "/predict", data=json.dumps({"rows": rows}).encode(),
                                 headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=120) as r:
        return [p["kp"] for p in json.loads(r.read())["predictions"]]


def api_rows(X: np.ndarray) -> list[dict]:
    """float32 행 → /predict 행. NaN(결측)은 null. 값은 float32 그대로(파이썬 float로 바꿔도 같은 값)."""
    return [{API_NAME[c]: (None if not np.isfinite(v) else float(v)) for c, v in zip(rules.FEATURES, row)} for row in X]


def parity(model, onx: bytes, base: dict, predict_url: str | None, post=http_post) -> dict:
    """ARCH 5-3: 고정 시험 구간의 정답이 있는 실제 행 전부(결측 섞은 행 포함)로 sklearn vs ONNX vs api /predict."""
    m = (base["part"] == "test") & np.isfinite(base["y"])
    X = base["X"][m]
    n = int(m.sum())
    sk = np.asarray(model.predict(X), dtype=np.float64).reshape(-1)
    ox = np.asarray(onnx_predict(onx, X), dtype=np.float64).reshape(-1)
    res = {"rows": n, "rows_with_missing": int((~np.isfinite(X)).any(axis=1).sum()), "tol": PARITY_TOL}
    # 비교 전에 개수·유한성부터: NaN이 섞이면 max()가 NaN을 건너뛰어 통과로 보일 수 있다(Codex #82 높음)
    bad = _shape_problem({"sklearn": sk, "onnx": ox}, n)
    if bad:
        return {**res, "api": "not_checked", "passed": False, "reason": bad}
    res["sklearn_onnx_max"] = float(np.max(np.abs(sk - ox))) if n else 0.0
    if predict_url is None:
        res.update(api="skipped", passed=False, reason="api /predict 주소 없음 → 컨테이너 parity를 못 함")
        return res
    try:
        chunks = [post(predict_url, api_rows(X[i:i + PREDICT_MAX_ROWS])) for i in range(0, n, PREDICT_MAX_ROWS)]
        api = np.array([float(k) for c in chunks for k in c], dtype=np.float64)
    except (OSError, ValueError, TypeError, KeyError) as e:
        return {**res, "api": "error", "passed": False, "reason": f"api /predict 호출 실패: {e!r}"}
    bad = _shape_problem({"api": api}, n)
    if bad:
        return {**res, "api": "checked", "passed": False, "reason": bad}
    res["onnx_api_max"] = float(np.max(np.abs(ox - api))) if n else 0.0
    res["sklearn_api_max"] = float(np.max(np.abs(sk - api))) if n else 0.0
    res["api"] = "checked"
    res["passed"] = n > 0 and max(res["sklearn_onnx_max"], res["onnx_api_max"], res["sklearn_api_max"]) < PARITY_TOL
    if n == 0:
        res["reason"] = "parity 입력 행이 없음"
    return res


def _shape_problem(preds: dict[str, np.ndarray], n: int) -> str | None:
    for name, p in preds.items():
        if p.shape != (n,):
            return f"{name} 예측 개수 {p.size} ≠ 입력 {n}행"
        if not np.isfinite(p).all():
            return f"{name} 예측에 유한하지 않은 값(NaN·Infinity) {int((~np.isfinite(p)).sum())}개"
    return None


@contextmanager
def api_container(image: str, onx: bytes, version: str, *, port: int = 18080, wait_s: float = 120, docker: str = "docker"):
    """실제 배포할 api 이미지(digest)에 후보 모델을 `/models/<version>/model.onnx`로 읽기 전용으로 붙여 띄운다(ARCH 5-3).
    서버 compose와 같은 모양(MODEL_DIR=/models, MODEL_VERSION). /health의 model_version이 후보 버전이 될 때까지 기다린 뒤 주소를 준다.
    DB는 붙이지 않는다(/predict는 DB를 쓰지 않음). 끝나면 컨테이너와 임시 폴더를 지운다."""
    root = Path(tempfile.mkdtemp(prefix="parity-models-"))
    name = f"parity-{os.getpid()}-{int(time.time())}"
    try:
        (root / version).mkdir()
        (root / version / "model.onnx").write_bytes(onx)
        for p in [root, root / version]:  # 컨테이너 사용자(uid 10001)가 읽을 수 있게
            p.chmod(0o755)
        (root / version / "model.onnx").chmod(0o644)
        subprocess.run([docker, "run", "-d", "--rm", "--name", name, "-p", f"127.0.0.1:{port}:8000",
                        "-v", f"{root}:/models:ro", "-e", "MODEL_DIR=/models", "-e", f"MODEL_VERSION={version}", image],
                       check=True, capture_output=True, text=True, timeout=300)
        url = f"http://127.0.0.1:{port}"
        deadline, seen = time.monotonic() + wait_s, None
        while True:
            try:
                with urllib.request.urlopen(url + "/health", timeout=5) as r:
                    seen = json.loads(r.read()).get("model_version")
                if seen == version:
                    break
            except (OSError, ValueError):
                pass
            if time.monotonic() > deadline:
                raise RuntimeError(f"api 컨테이너 /health model_version이 {version}이 되지 않음(마지막: {seen!r})")
            time.sleep(2)
        yield url
    finally:
        subprocess.run([docker, "rm", "-f", name], capture_output=True, timeout=60)
        shutil.rmtree(root, ignore_errors=True)


def main(argv: list[str] | None = None, gate_cmd: list[str] | None = None, post=http_post, serve=api_container) -> dict:
    a = argparse.ArgumentParser()
    a.add_argument("--base", required=True, type=Path)
    a.add_argument("--live", type=Path)
    a.add_argument("--current", type=Path, help="운영 모델 폴더(model.onnx, model.json). 없으면 첫 모델")
    a.add_argument("--version", required=True)
    a.add_argument("--out", required=True, type=Path)
    api = a.add_mutually_exclusive_group()
    api.add_argument("--predict-url", help="이미 떠 있는 api 주소(시험용)")
    api.add_argument("--api-image", help="실제 배포 중인 api 이미지(digest). 후보 모델을 붙여 띄워 parity")
    args = a.parse_args(argv)
    out = args.out
    if out.exists() and any(out.iterdir()):
        # 지난 실행의 model.json이 새 model.onnx 옆에 남으면 '통과한 경우에만 카드' 규칙이 깨진다(Codex #82 중간)
        raise SystemExit(f"출력 폴더 {out}가 비어 있지 않음 — 실행마다 새 폴더를 쓴다")
    out.mkdir(parents=True, exist_ok=True)
    base = load(args.base)
    live = load(args.live) if args.live else None
    # 분할 명세·입력 해시: 결과와 상관없이 늘 남긴다(record job이 버킷 datasets/<버전>/에 보존, ARCH 5 export, Codex 4456862 P2)
    (out / "split.json").write_text(json.dumps(split_spec(args.base, base, args.live, live), indent=1, ensure_ascii=False) + "\n")
    current = json.loads((args.current / "model.json").read_text()) if args.current else None
    result = {"version": args.version, "first_model": current is None,
              "current_version": None if current is None else current["version"]}

    if current is not None:
        n = new_blocks(live, np.datetime64(current["trained_until"], "h"))
        result["new_blocks"] = n
        if n < rules.NEW_BLOCKS_MIN:
            return _finish(out, result, "no_new_samples")

    X, y, trained_until = training_rows(base, live)
    model = fit(X, y)
    onx = to_onnx(model)
    (out / "model.onnx").write_bytes(onx)
    ev = {"first_model": current is None,
          "candidate": evaluate(lambda Xt: onnx_predict(onx, Xt), base),
          "current": None if current is None else
          evaluate(lambda Xt: onnx_predict((args.current / "model.onnx").read_bytes(), Xt), base),
          "persistence": evaluate(rules.persistence, base)}
    (out / "eval.json").write_text(json.dumps(ev, indent=1) + "\n")
    result["gate"] = run_gate(out / "eval.json", gate_cmd)
    result["model"] = {"version": args.version, "onnx_sha256": hashlib.sha256(onx).hexdigest(),
                       "features": rules.FEATURES, "train_rows": int(len(y)), "trained_until": str(trained_until)}
    if not result["gate"]["pass"]:
        return _finish(out, result, "gate_failed")
    if args.api_image:
        try:
            with serve(args.api_image, onx, args.version) as url:
                result["parity"] = parity(model, onx, base, url, post)
        except (OSError, RuntimeError, subprocess.SubprocessError) as e:
            result["parity"] = {"api": "error", "passed": False, "reason": f"api 컨테이너를 띄우지 못함: {e!r}"}
        result["parity"]["api_image"] = args.api_image
    else:
        result["parity"] = parity(model, onx, base, args.predict_url, post)
    if not result["parity"]["passed"]:
        return _finish(out, result, "parity_failed")
    # model.json: 승격·롤백이 읽는 모델 카드. 승격은 이 onnx_sha256과 같은 파일일 때만(ARCH 5-3)
    (out / "model.json").write_text(json.dumps({**result["model"], "eval": ev, "gate": result["gate"],
                                                "parity": result["parity"]}, indent=1) + "\n")
    return _finish(out, result, "promotable")


def _finish(out: Path, result: dict, outcome: str) -> dict:
    result["outcome"] = outcome
    (out / "result.json").write_text(json.dumps(result, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps({k: result.get(k) for k in ["outcome", "version", "first_model", "new_blocks"]}, ensure_ascii=False))
    return result


if __name__ == "__main__":
    main()
