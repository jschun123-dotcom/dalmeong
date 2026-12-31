"""매일 재학습의 계약 (이슈 #23, ARCH 4-2·5·5-3·5-5). 작은 합성 묶음으로 돈다(몇 초).

- 새 표본: 직전 학습 뒤 완전한 새 블록 4개 이상일 때만 학습 (3개 → no_new_samples)
- 시험 구간(2020~2025)은 학습에 절대 들어가지 않는다
- 게이트: 사람이 쓴 training/gate.py를 그대로 부른다. 합격 = 종료 코드 0 + pass:true, 불합격 = 1 + pass:false, 그 밖은 오류(승격 안 함)
- parity: 시험 구간의 정답 있는 실제 행 전부(결측 섞음), 최대 차이 < 1e-4, NaN·개수 다름·api 없음이면 통과 아님
- promotable일 때만 model.json, 그 해시 = model.onnx 파일 해시. 출력 폴더는 비어 있어야 함
"""
import hashlib
import json
import sys
from contextlib import contextmanager

import numpy as np
import pytest

pytest.importorskip("skl2onnx")

from training import retrain, rules  # noqa: E402
from training.build_base import write_csv  # noqa: E402
from training.train import onnx_predict  # noqa: E402


def rows(start: str, n: int, seed: int, missing_every: int = 0) -> dict:
    rng = np.random.default_rng(seed)
    t = np.datetime64(start, "h") + np.arange(n) * 3
    X = rng.normal(size=(n, 5)).astype(np.float32)
    X[:, 4] = np.round(rng.uniform(0, 9, n) * 3) / 3
    y = np.clip(X[:, 4] * 0.8 - X[:, 2] * 0.5 + 0.5, 0, 9).astype(np.float32)
    if missing_every:
        X[::missing_every, 1] = np.nan
    d = {"t": t.astype(np.int64), "kp_target": y,
         "kp_prev_status": np.full(n, "definitive"), "kp_target_status": np.full(n, "definitive")}
    d.update({c: X[:, j] for j, c in enumerate(rules.FEATURES)})
    return d


@pytest.fixture
def base(tmp_path):
    p = tmp_path / "base.csv"
    d = {k: np.concatenate([a, b]) for (k, a), b in zip(rows("2015-01-01T00", 400, 1).items(),
                                                          rows("2021-01-01T00", 200, 2, missing_every=9).values())}
    write_csv(d, p)
    return p


def live_csv(tmp_path, n, start="2026-11-20T00", missing_every=0):
    p = tmp_path / f"live{n}.csv"
    write_csv(rows(start, n, 3, missing_every), p)
    return p


def gate(tmp_path, code: int, stdout: str | None = None):
    """가짜 게이트: 종료 코드 code, 표준 출력 stdout(기본은 종료 코드와 맞는 {"pass": …})."""
    body = stdout if stdout is not None else json.dumps({"pass": code == 0, "checks": []})
    s = tmp_path / f"gate{code}_{abs(hash(body))}.py"
    s.write_text(f"import json,sys; json.load(open(sys.argv[1])); sys.stdout.write({body!r}); sys.exit({code})")
    return [sys.executable, str(s)]


def onnx_post(out):
    """가짜 api /predict: 저장된 model.onnx로 계산(컨테이너가 같은 파일을 쓴다고 보고)."""
    def post(url, rws):
        X = np.array([[np.nan if r[retrain.API_NAME[c]] is None else r[retrain.API_NAME[c]] for c in rules.FEATURES]
                      for r in rws], dtype=np.float32)
        return onnx_predict((out / "model.onnx").read_bytes(), X).tolist()
    return post


def run(tmp_path, base, *extra, gate_cmd=None, post=None, out="out"):
    o = tmp_path / out
    return retrain.main(["--base", str(base), "--version", "v-" + out, "--out", str(o), *extra],
                        gate_cmd=gate_cmd, post=post or onnx_post(o)), o


def test_new_blocks_hand_counted(tmp_path):
    live = retrain.load(live_csv(tmp_path, 6, missing_every=4))
    # 결측 행 = 0, 4. 완전한 행 = 1, 2, 3, 5
    assert retrain.new_blocks(live, None) == 4
    assert retrain.new_blocks(live, live["t"][1]) == 3  # 2, 3, 5
    assert retrain.new_blocks(live, live["t"][5]) == 0
    assert retrain.new_blocks(None, None) == 0


def test_test_period_never_in_training(tmp_path, base):
    b = retrain.load(base)
    X, y, until = retrain.training_rows(b, None)
    assert len(y) == 400 and until < rules.TEST_START
    bad = retrain.load(live_csv(tmp_path, 4, start="2024-01-01T00"))
    with pytest.raises(ValueError):
        retrain.training_rows(b, bad)


def test_bootstrap_calls_the_real_gate(tmp_path, base):
    # 게이트 명령을 주지 않으면 사람이 쓴 training.gate를 그대로 부른다. 합성 묶음은 폭풍 블록이 400개 미만 → G3 불합격(판정은 게이트가)
    r, o = run(tmp_path, base, "--predict-url", "http://api")
    assert r["first_model"] and r["outcome"] == "gate_failed"
    g = r["gate"]
    assert g["status"] == "failed" and g["exit_code"] == 1
    assert [c["id"] for c in g["detail"]["checks"]] == ["G1", "G2", "G3"]
    assert "400" in next(c for c in g["detail"]["checks"] if c["id"] == "G3")["reason"]
    ev = json.loads((o / "eval.json").read_text())
    assert ev["current"] is None and ev["first_model"] and set(ev["candidate"]) >= {"rmse", "storm_rmse", "storm_blocks"}
    assert "parity" not in r and not (o / "model.json").exists()


@pytest.mark.parametrize("code, stdout, want", [
    (0, '{"pass": true, "checks": []}', "passed"),
    (1, '{"pass": false, "checks": []}', "failed"),
    (0, '{"pass": false}', "error"),     # 종료 코드 0인데 JSON은 불합격
    (1, '{"pass": true}', "error"),      # 어긋남
    (0, "not json", "error"),            # 깨진 JSON
    (0, '{"checks": []}', "error"),      # pass 없음
    (0, '{"pass": "true"}', "error"),    # bool이 아님
    (2, '{"pass": false, "error": "x"}', "error"),  # 게이트 입력 오류
])
def test_gate_pass_needs_exit_code_and_json_to_agree(tmp_path, code, stdout, want):
    ev = tmp_path / "eval.json"
    ev.write_text("{}")
    g = retrain.run_gate(ev, gate(tmp_path, code, stdout))
    assert g["status"] == want and g["pass"] is (want == "passed")


def test_out_folder_must_be_empty(tmp_path, base):
    # 성공한 폴더에 다시 돌리면(실패하더라도) 옛 model.json이 남지 않게 아예 거부
    _, o = run(tmp_path, base, "--predict-url", "http://api", gate_cmd=gate(tmp_path, 0), out="same")
    assert (o / "model.json").exists()
    with pytest.raises(SystemExit):
        run(tmp_path, base, "--predict-url", "http://api", gate_cmd=gate(tmp_path, 1), out="same")


def test_promotable_writes_model_card_with_file_hash(tmp_path, base):
    r, o = run(tmp_path, base, "--predict-url", "http://api", gate_cmd=gate(tmp_path, 0))
    assert r["outcome"] == "promotable"
    card = json.loads((o / "model.json").read_text())
    assert card["onnx_sha256"] == hashlib.sha256((o / "model.onnx").read_bytes()).hexdigest()
    assert card["trained_until"] == "2015-02-19T21"  # 2015-01-01 00시 + 399 × 3시간 = 1197시간 = 49일 21시간
    p = card["parity"]
    assert p["rows"] == 200 and p["rows_with_missing"] == 23 and p["passed"]  # 200행 중 0, 9, …, 198 → 23행


def test_gate_fail_and_error_do_not_promote(tmp_path, base):
    for code, out in [(1, "f1"), (2, "f2")]:
        r, o = run(tmp_path, base, "--predict-url", "http://api", gate_cmd=gate(tmp_path, code), out=out)
        assert r["outcome"] == "gate_failed" and "parity" not in r and not (o / "model.json").exists()
    assert r["gate"]["status"] == "error"


def test_parity_fails_on_drift_or_missing_api(tmp_path, base):
    drift = lambda o: (lambda url, rws: [k + 2e-4 for k in onnx_post(o)(url, rws)])  # noqa: E731
    o = tmp_path / "d"
    r = retrain.main(["--base", str(base), "--version", "d", "--out", str(o), "--predict-url", "http://api"],
                     gate_cmd=gate(tmp_path, 0), post=drift(o))
    assert r["outcome"] == "parity_failed" and r["parity"]["onnx_api_max"] >= 1e-4
    r, _ = run(tmp_path, base, gate_cmd=gate(tmp_path, 0), out="noapi")
    assert r["outcome"] == "parity_failed" and r["parity"]["api"] == "skipped"


@pytest.mark.parametrize("name, spoil", [
    ("nan", lambda ks: [float("nan")] * 2 + ks[2:]),        # 앞 몇 개만 NaN: max()가 건너뛰면 통과로 보일 수 있던 경우
    ("allnan", lambda ks: [float("nan")] * len(ks)),
    ("inf", lambda ks: ks[:-1] + [float("inf")]),
    ("short", lambda ks: ks[:-1]),                           # 응답 개수가 하나 모자람
    ("long", lambda ks: ks + [1.0]),
])
def test_parity_rejects_nonfinite_or_wrong_count(tmp_path, base, name, spoil):
    o = tmp_path / name
    post = lambda url, rws: spoil(onnx_post(o)(url, rws))  # noqa: E731
    r = retrain.main(["--base", str(base), "--version", name, "--out", str(o), "--predict-url", "http://api"],
                     gate_cmd=gate(tmp_path, 0), post=post)
    assert r["outcome"] == "parity_failed" and not r["parity"]["passed"] and r["parity"]["reason"]
    assert not (o / "model.json").exists()


def test_api_image_runs_candidate_in_container_for_parity(tmp_path, base):
    calls = []

    @contextmanager
    def fake_serve(image, onx, version):
        calls.append((image, hashlib.sha256(onx).hexdigest(), version))
        yield "http://127.0.0.1:18080"

    o = tmp_path / "img"
    img = "ghcr.io/o/r/api@sha256:" + "a" * 64
    r = retrain.main(["--base", str(base), "--version", "v-img", "--out", str(o), "--api-image", img],
                     gate_cmd=gate(tmp_path, 0), post=onnx_post(o), serve=fake_serve)
    assert r["outcome"] == "promotable" and r["parity"]["api"] == "checked" and r["parity"]["api_image"] == img
    # 컨테이너에 붙인 모델 = 올릴 model.onnx(같은 해시), 버전 = 후보 버전
    assert calls == [(img, hashlib.sha256((o / "model.onnx").read_bytes()).hexdigest(), "v-img")]


def test_api_container_start_failure_is_parity_failure(tmp_path, base):
    @contextmanager
    def broken(image, onx, version):
        raise RuntimeError("api 컨테이너 /health model_version이 v가 되지 않음")
        yield  # pragma: no cover

    o = tmp_path / "broken"
    r = retrain.main(["--base", str(base), "--version", "v", "--out", str(o), "--api-image", "img"],
                     gate_cmd=gate(tmp_path, 0), serve=broken)
    assert r["outcome"] == "parity_failed" and r["parity"]["api"] == "error"
    assert not (o / "model.json").exists()


def test_retrain_needs_four_new_blocks_and_compares_with_current(tmp_path, base):
    _, cur = run(tmp_path, base, "--predict-url", "http://api", gate_cmd=gate(tmp_path, 0), out="cur")
    r, o = run(tmp_path, base, "--live", str(live_csv(tmp_path, 3)), "--current", str(cur), gate_cmd=gate(tmp_path, 0), out="few")
    assert r["outcome"] == "no_new_samples" and r["new_blocks"] == 3 and not (o / "model.onnx").exists()
    r, o = run(tmp_path, base, "--live", str(live_csv(tmp_path, 4)), "--current", str(cur), "--predict-url", "http://api",
               gate_cmd=gate(tmp_path, 0), out="ok")
    assert r["outcome"] == "promotable" and r["new_blocks"] == 4 and r["current_version"] == "v-cur"
    ev = json.loads((o / "eval.json").read_text())
    assert ev["current"]["rows"] == ev["candidate"]["rows"]  # 같은 시험 행으로 둘 다 평가
    assert json.loads((o / "model.json").read_text())["trained_until"] == "2026-11-20T09"


def test_split_spec_written_for_every_outcome(tmp_path, base):
    # 승격 여부와 상관없이 분할 명세·입력 해시를 남긴다(버킷 보존용, Codex 4456862 P2)
    _, cur = run(tmp_path, base, "--predict-url", "http://api", gate_cmd=gate(tmp_path, 0), out="cur")
    live = live_csv(tmp_path, 3)
    for extra, out, want in [(["--live", str(live), "--current", str(cur)], "few", "no_new_samples"),
                             ([], "fail", "gate_failed")]:
        r, o = run(tmp_path, base, *extra, gate_cmd=gate(tmp_path, 1), out=out)
        assert r["outcome"] == want
        s = json.loads((o / "split.json").read_text())
        assert s["test"] == [str(rules.TEST_START), str(rules.TEST_END)]
        assert s["inputs"]["base"]["sha256"] == hashlib.sha256(base.read_bytes()).hexdigest()
        assert s["test_rows"] == 200 - 23  # 시험 구간 200행 중 결측 23행 제외
    assert s["inputs"]["live"] is None
    s_few = json.loads((tmp_path / "few" / "split.json").read_text())
    assert s_few["inputs"]["live"]["sha256"] == hashlib.sha256(live.read_bytes()).hexdigest()


def test_api_rows_names_and_nulls():
    X = np.array([[450.0, np.nan, -2.0, 6.0, 2.0]], dtype=np.float32)
    assert retrain.api_rows(X) == [{"speed_kms": 450.0, "density_cc": None, "bz_gsm_nt": -2.0, "bt_nt": 6.0, "kp_prev": 2.0}]
