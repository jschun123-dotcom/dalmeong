"""임시 수집기(euclid `~/mp5-collect`) 자료 묶음을 DB로 옮긴다 (이슈 #128). 한 번 쓰는 도구, 다시 돌려도 같은 결과.

묶음 = `~/mp5-collect/data/` 아래 네 폴더를 그대로 담은 것(scripts/collect_bundle.sh). 파일은 받은 원본 그대로(gzip),
이름은 받은 시각(UTC) `YYYYMMDDTHHMMZ.json.gz`·`.txt.gz`:

    swpc/rtsw_wind_1m/…        → observations(kind plasma)
    swpc/rtsw_mag_1m/…         → observations(kind mag)
    swpc/noaa_planetary_k_index/… → labels(provisional_swpc)
    gfz/kp_ap_nowcast/…        → labels(provisional_gfz·definitive)

읽기는 정식 수집기와 같은 함수(collector.obs.sources)를 쓴다 → 같은 원본이면 같은 값이 들어간다.
규칙
- 관측값: 같은 (kind, 위성, 시각)은 **이미 DB에 있으면 건너뜀**(정식 수집기 값을 그대로 둠). 묶음 안에서 여러 파일에
  겹쳐 나온 같은 분은 **가장 먼저 받은 파일의 값**(정식 수집기도 처음 넣은 값을 남김 — ON CONFLICT DO NOTHING).
  fetched_at = 그 파일을 받은 시각. 겹친 분은 DB 값과 같은지 세어 보고(겹친 구간 값 비교, #128 완료 조건)에 남긴다.
- 정답: 덮어쓰지 않고 이력으로(collector.obs.store.save_labels — 값이 바뀐 블록만 새 개정). received_at = 받은 시각,
  source_ref = `euclid:<묶음 안 경로>`. 받은 시각 순서대로 넣는다.
- 형식 오류(이름이 받은 시각이 아님, gzip 깨짐, 원본 모양이 다름)는 **그 파일만** 건너뛰고 목록에 남긴다(일부 행만 넣지 않음).
  하나라도 있으면 끝에 종료 코드 1(나머지는 들어감 — 다시 돌려도 중복 없이 같은 결과).
- 네 폴더 밖의 파일(히마와리·SDO 등)은 보지 않는다.
- 묶음 자체가 이상하면(폴더 없음·네 폴더 중 빠진 것·폴더에 유효한 파일이 없음) 아무것도 넣지 않고 종료 코드 2.

사용: `python -m collector.obs.import_bundle <풀어 둔 폴더> [DB 주소]` (DB 주소가 없으면 DATABASE_URL)
"""

from __future__ import annotations

import gzip
import math
import os
import re
import sys
import zlib
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from collector.obs import sources, store
from db import dialect

FOLDERS = {
    "swpc/rtsw_wind_1m": "plasma",
    "swpc/rtsw_mag_1m": "mag",
    "swpc/noaa_planetary_k_index": "kp_swpc",
    "gfz/kp_ap_nowcast": "kp_gfz",
}
NAME = re.compile(r"^(\d{8}T\d{4})Z\.(json|txt)\.gz$")
VALUE_COLUMNS = ("speed_kms", "density_cc", "bz_gsm_nt", "bt_nt")


class BundleError(ValueError):
    """묶음 자체를 쓸 수 없음(잘못된 루트·필수 폴더 없음·유효 파일 없음). DB에 아무것도 넣기 전에 멈춘다."""


@dataclass
class Report:
    files: dict[str, int] = field(default_factory=lambda: dict.fromkeys(FOLDERS.values(), 0))
    added: dict[str, int] = field(default_factory=lambda: dict.fromkeys(FOLDERS.values(), 0))
    skipped: dict[str, int] = field(default_factory=lambda: {"plasma": 0, "mag": 0})  # 이미 DB에 있던 분
    differ: dict[str, int] = field(default_factory=lambda: {"plasma": 0, "mag": 0})  # 그중 값이 다른 분
    span: dict[str, tuple[datetime, datetime]] = field(default_factory=dict)  # 넣으려던 자료의 시각 범위
    errors: list[str] = field(default_factory=list)

    def widen(self, kind: str, t: datetime) -> None:
        lo, hi = self.span.get(kind, (t, t))
        self.span[kind] = (min(lo, t), max(hi, t))

    def table(self) -> str:
        """이슈 댓글에 붙일 건수 표(마크다운)."""
        lines = ["| 자료 | 파일 | 새로 넣음 | 이미 있어 건너뜀(값 다름) | 자료 시각 범위(UTC) |", "|---|---|---|---|---|"]
        for kind in FOLDERS.values():
            lo_hi = self.span.get(kind)
            rng = f"{lo_hi[0]:%m-%d %H:%M} ~ {lo_hi[1]:%m-%d %H:%M}" if lo_hi else "—"
            skip = f"{self.skipped[kind]}({self.differ[kind]})" if kind in self.skipped else "—"
            lines.append(f"| {kind} | {self.files[kind]} | {self.added[kind]} | {skip} | {rng} |")
        lines.append(f"\n형식 오류로 건너뛴 파일: {len(self.errors)}개")
        lines += [f"- {e}" for e in self.errors[:20]]
        return "\n".join(lines)


def scan(root: Path, report: Report) -> list[tuple[datetime, str, Path, str]]:
    """(받은 시각, 종류, 파일, 묶음 안 경로)를 받은 시각 순서로. 이름이 틀린 파일은 오류 목록에."""
    found = []
    for folder, kind in FOLDERS.items():
        base = root / folder
        if not base.is_dir():
            continue
        for p in base.rglob("*"):
            if not p.is_file():
                continue
            rel = p.relative_to(root).as_posix()
            m = NAME.match(p.name)
            try:
                if not m:
                    raise ValueError("이름이 받은 시각(YYYYMMDDTHHMMZ)이 아님")
                fetched = datetime.strptime(m.group(1), "%Y%m%dT%H%M").replace(tzinfo=UTC)
            except ValueError as e:
                report.errors.append(f"{rel}: {e}")
                continue
            found.append((fetched, kind, p, rel))
    found.sort(key=lambda x: (x[0], x[3]))
    return found


def _same(a: float | None, b: float | None) -> bool:
    if a is None or b is None:
        return a is None and b is None
    return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-9)


def _existing(conn, kind: str, lo: datetime, hi: datetime) -> dict:
    cur = conn.cursor()
    cur.execute(dialect.q(conn, "SELECT satellite, observed_at, " + ", ".join(VALUE_COLUMNS) +
                          " FROM observations WHERE kind = ? AND observed_at >= ? AND observed_at <= ?"),
                (kind, dialect.ts(conn, lo), dialect.ts(conn, hi)))
    return {(r[0], dialect.from_db(r[1])): tuple(None if v is None else float(v) for v in r[2:]) for r in cur.fetchall()}


def check_bundle(root: Path, found: list) -> None:
    """필수 네 폴더가 모두 있고 폴더마다 이름이 맞는 파일이 하나 이상인지(Codex 검토 6492acb ②). 아니면 BundleError"""
    if not root.is_dir():
        raise BundleError(f"묶음 폴더가 없음: {root}")
    missing = [f for f in FOLDERS if not (root / f).is_dir()]
    if missing:
        raise BundleError(f"필수 폴더 없음(루트가 data/ 폴더인지 확인): {', '.join(missing)}")
    empty = [f for f, kind in FOLDERS.items() if not any(k == kind for _, k, _, _ in found)]
    if empty:
        raise BundleError(f"유효한 파일(YYYYMMDDTHHMMZ.json.gz·.txt.gz)이 없는 폴더: {', '.join(empty)}")


def import_bundle(conn, root: Path) -> Report:
    report = Report()
    first: dict[tuple[str, str, datetime], tuple[sources.Observation, datetime]] = {}
    found = scan(Path(root), report)
    check_bundle(Path(root), found)  # 쓸 수 없는 묶음이면 DB를 건드리기 전에 멈춤
    for fetched, kind, path, rel in found:
        report.files[kind] += 1
        try:
            body = gzip.decompress(path.read_bytes())
            if kind in ("plasma", "mag"):
                rows = sources.parse_solar_wind(kind, body)
            else:
                parse = sources.parse_kp_swpc if kind == "kp_swpc" else sources.parse_kp_gfz
                values = parse(body, fetched)
        except (OSError, EOFError, zlib.error, sources.ParseError) as e:
            report.errors.append(f"{rel}: {type(e).__name__}: {str(e)[:120]}")
            continue
        if kind in ("plasma", "mag"):
            for o in rows:
                first.setdefault((o.kind, o.satellite, o.observed_at), (o, fetched))
        else:
            for v in values:
                report.widen(kind, v.block_start)
            report.added[kind] += store.save_labels(conn, values, f"euclid:{rel}", fetched)

    for kind in ("plasma", "mag"):
        mine = [(o, f) for (k, _, _), (o, f) in first.items() if k == kind]
        if not mine:
            continue
        times = [o.observed_at for o, _ in mine]
        report.widen(kind, min(times))
        report.widen(kind, max(times))
        have = _existing(conn, kind, min(times), max(times))
        by_fetched: dict[datetime, list] = {}
        for o, f in mine:
            old = have.get((o.satellite, o.observed_at))
            if old is not None:
                report.skipped[kind] += 1
                if not all(_same(a, b) for a, b in zip(old, (o.speed_kms, o.density_cc, o.bz_gsm_nt, o.bt_nt))):
                    report.differ[kind] += 1
                continue
            by_fetched.setdefault(f, []).append(o)
        for f, rows in sorted(by_fetched.items()):
            report.added[kind] += store.save_observations(conn, rows, f)
    return report


def main(argv: list[str]) -> int:
    from db.migrate import connect

    if len(argv) < 2:
        print("사용법: python -m collector.obs.import_bundle <풀어 둔 폴더> [DB 주소]", file=sys.stderr)
        return 2
    target = argv[2] if len(argv) > 2 else os.environ.get("DATABASE_URL")
    if not target:
        print("DB 주소가 없음(인자 또는 DATABASE_URL)", file=sys.stderr)
        return 2
    conn = connect(target)
    try:
        report = import_bundle(conn, Path(argv[1]))
    except BundleError as e:
        print(f"묶음을 쓸 수 없음 — 아무것도 넣지 않음: {e}", file=sys.stderr)
        return 2
    finally:
        conn.close()
    print(report.table())
    return 1 if report.errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
