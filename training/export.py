"""DB(실시간으로 쌓인 관측·정답) → 학습 묶음 `live.csv` (이슈 #23, ARCHITECTURE 4-1·4-2·5).

사용: uv run python -m training.export <DB 주소> <출력 폴더>   (서버의 export job이 돌린다)

`features_targets.csv`(기반 묶음, build_base.py)와 **같은 열·같은 형식**으로 쓴다 → 학습 코드는 둘을 그대로 이어 붙인다.
1행 = 정답이 있는 블록 t 하나 (best_labels에 t가 있는 블록)
- 태양풍 4개: [t−3h, t)의 active 1분 값 평균, 유효 분이 절반 미만이면 결측 — **예보 발행(collector/forecast/inputs.py)과 같은 함수**
- 한 블록 전 Kp [t−6h, t−3h): 학습은 **가장 좋은 정답**(definitive > provisional_gfz > provisional_swpc, ARCH 4-1 학습 정의).
  서빙은 SWPC 추정값을 쓰므로 둘이 다를 수 있다 → 상태를 kp_prev_status에 남긴다
- 목표 [t, t+3h): 가장 좋은 정답과 그 상태
- 열 이름은 학습 쪽(v, n, bz_gsm, bt)을 쓴다: v = speed_kms, n = density_cc, bz_gsm = bz_gsm_nt, bt = bt_nt
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import numpy as np

from collector.forecast.inputs import BLOCK, load_inputs
from db import dialect
from db.labels import best_label
from training.build_base import write_csv

SERVING_NAME = {"v": "speed_kms", "n": "density_cc", "bz_gsm": "bz_gsm_nt", "bt": "bt_nt"}


def _hour(t) -> int:
    return int(np.datetime64(dialect.utc(t).replace(tzinfo=None), "h").astype(np.int64))


def labelled_blocks(conn) -> list:
    cur = conn.cursor()
    cur.execute("SELECT block_start FROM best_labels ORDER BY block_start")
    return [dialect.from_db(r[0]) for r in cur.fetchall()]


def export_rows(conn) -> dict[str, np.ndarray]:
    blocks = labelled_blocks(conn)
    cols: dict[str, list] = {c: [] for c in ["t", "v", "n", "bz_gsm", "bt", "kp_prev", "kp_prev_status",
                                             "kp_target", "kp_target_status"]}
    for t in blocks:
        inp = load_inputs(conn, t)
        prev, target = best_label(conn, t - 2 * BLOCK), best_label(conn, t)
        cols["t"].append(_hour(t))
        for c, name in SERVING_NAME.items():
            v = getattr(inp, name)
            cols[c].append(np.nan if v is None else v)
        cols["kp_prev"].append(np.nan if prev is None else prev.kp)
        cols["kp_prev_status"].append("" if prev is None else prev.status)
        cols["kp_target"].append(target.kp)
        cols["kp_target_status"].append(target.status)
    out = {c: np.array(v, dtype=np.float32) for c, v in cols.items() if c != "t" and not c.endswith("_status")}
    out["t"] = np.array(cols["t"], dtype=np.int64)
    out["kp_prev_status"] = np.array(cols["kp_prev_status"], dtype=str)
    out["kp_target_status"] = np.array(cols["kp_target_status"], dtype=str)
    return out


def main(target: str, out: str) -> None:
    from db.migrate import connect

    outd = Path(out)
    outd.mkdir(parents=True, exist_ok=True)
    conn = connect(target)
    try:
        rows = export_rows(conn)
    finally:
        conn.close()
    csv = outd / "live.csv"
    write_csv(rows, csv)
    manifest = {"file": csv.name, "sha256": hashlib.sha256(csv.read_bytes()).hexdigest(), "rows": len(rows["t"]),
                "t_first": str(rows["t"][0].astype("datetime64[h]")) if len(rows["t"]) else None,
                "t_last": str(rows["t"][-1].astype("datetime64[h]")) if len(rows["t"]) else None}
    (outd / "live_manifest.json").write_text(json.dumps(manifest, indent=1) + "\n")
    print(json.dumps(manifest))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
