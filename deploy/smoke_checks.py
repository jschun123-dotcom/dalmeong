"""서비스별 확인(deploy/smoke.sh)의 판정 규칙 (이슈 #22, ARCHITECTURE 6-3, contracts-1A 1·2절).

smoke.sh가 컨테이너 안·caddy 너머에서 받은 응답을 넘기면 여기서 통과/실패를 정한다. 표준 라이브러리만 쓴다(러너의 python3).
  python3 deploy/smoke_checks.py predict <HTTP 코드> <본문> <기대 모델(none|버전|빈칸)>
  python3 deploy/smoke_checks.py eio-open <본문>          → sid를 출력
  python3 deploy/smoke_checks.py sio-connected <본문>
  python3 deploy/smoke_checks.py music <tracks.json> <바깥 주소>   (#205, stack_check.sh: 곡마다 200 + SHA-256 일치)
실패하면 이유를 stderr에 쓰고 1로 끝난다.
"""

from __future__ import annotations

import hashlib
import json
import math
import sys
import urllib.error
import urllib.request

# 내부 /predict에 보내는 한 행(계약 2절 예시의 둘째 행: 결측이 섞인 정상 입력)
PREDICT_BODY = {"rows": [{"speed_kms": None, "density_cc": None, "bz_gsm_nt": -8.0, "bt_nt": 9.4, "kp_prev": 4.0}]}


class CheckError(Exception):
    pass


def judge_predict(status: int, body: str, expect_model: str | None) -> str:
    """내부 /predict 응답 판정(계약 2절). 모델 없음이면 503 model_not_loaded만 정상, 모델이 있으면 200 + 행 수만큼 숫자 kp.

    expect_model: "none"(모델 없는 첫 배포) / 버전 문자열 / None(모르면 /health가 정한 대로 둘 중 하나).
    """
    try:
        data = json.loads(body)
    except ValueError as e:
        raise CheckError(f"/predict 본문이 JSON이 아님: {body[:200]!r}") from e
    if status == 503:
        detail = data.get("detail") if isinstance(data, dict) else None
        if not (isinstance(detail, dict) and detail.get("code") == "model_not_loaded"):
            raise CheckError(f"/predict 503인데 model_not_loaded가 아님: {data}")
        if expect_model not in (None, "", "none"):
            raise CheckError(f"모델 {expect_model}이어야 하는데 /predict가 모델 없음(503)")
        return "none"
    if status == 200:
        if expect_model == "none":
            raise CheckError("모델 없음이어야 하는데 /predict가 200")
        preds = data.get("predictions") if isinstance(data, dict) else None
        n = len(PREDICT_BODY["rows"])
        if not (isinstance(preds, list) and len(preds) == n):
            raise CheckError(f"/predict 200인데 예측이 {n}개가 아님: {data}")
        for p in preds:
            kp = p.get("kp") if isinstance(p, dict) else None
            if isinstance(kp, bool) or not isinstance(kp, (int, float)) or not math.isfinite(kp):
                raise CheckError(f"/predict kp가 유한한 숫자가 아님(NaN·무한대 포함): {p}")
        version = data.get("model_version")
        if expect_model and version != expect_model:
            raise CheckError(f"/predict model_version {version} != {expect_model}")
        return str(version)
    raise CheckError(f"/predict → {status} (200 또는 모델 없음 503이어야 함): {body[:200]!r}")


def engineio_sid(body: str) -> str:
    """Engine.IO v4 polling 열기 응답(예: '0{"sid":"…",…}') → sid."""
    if not body.startswith("0{"):
        raise CheckError(f"room socket.io 열기 응답이 아님: {body[:120]!r}")
    try:
        sid = json.loads(body[1:])["sid"]
    except (ValueError, KeyError, TypeError) as e:
        raise CheckError(f"room socket.io 열기 응답에 sid 없음: {body[:120]!r}") from e
    if not isinstance(sid, str) or not sid:
        raise CheckError("room socket.io sid가 비었음")
    return sid


def socketio_connected(body: str) -> bool:
    """polling으로 받은 묶음(패킷 사이 \\x1e)에 Socket.IO 연결 확인('40{…sid…}')이 있는가. 거절('44')이면 실패."""
    packets = body.split("\x1e")
    for p in packets:
        if p.startswith("44"):
            raise CheckError(f"room이 연결을 거절함: {p[:120]!r}")
    if any(p.startswith("40{") and '"sid"' in p for p in packets):
        return True
    raise CheckError(f"room Socket.IO 연결 확인(40)이 없음: {body[:120]!r}")


def judge_music(track: dict, status: int, body: bytes) -> str:
    """곡 파일 하나(#205): 200이고 받은 내용의 SHA-256이 tracks.json과 같아야 한다(404·다른 파일·해시 미고정이면 실패)."""
    path = track.get("file")
    if status != 200:
        raise CheckError(f"곡 {path} → {status} (200이어야 함: 서버 music/에 곡이 없음 — music.yml로 버킷에 올렸는지)")
    want = track.get("sha256")
    if not (isinstance(want, str) and len(want) == 64):
        # #182: 배포·확인은 해시를 고정한 곡만(Codex 8320bf0 중간). 해시 수집은 music.yml 첫 올리기에서만 허용 → catalog.json에 기록한 뒤 배포
        raise CheckError(f"곡 {path}의 sha256이 catalog.json에 고정되지 않음({want!r}) — 해시를 기록한 뒤 배포")
    got = hashlib.sha256(body).hexdigest()
    if got != want:
        raise CheckError(f"곡 {path}의 SHA-256이 다름: 기대 {want}, 받음 {got} ({len(body)}바이트)")
    return f"{path} 200 ({len(body) / 1e6:.1f} MB, 해시 일치)"


def check_music(tracks_path: str, base: str) -> list[str]:
    """tracks.json의 곡마다 바깥 주소에서 받아 judge_music. 곡 목록이 비면 실패(확인할 것이 없음)."""
    with open(tracks_path, encoding="utf-8") as f:
        data = json.load(f)
        tracks = data["tracks"] if isinstance(data, dict) else data
    if not tracks:
        raise CheckError(f"{tracks_path}에 곡이 없음")
    out = []
    for t in tracks:
        try:
            with urllib.request.urlopen(base.rstrip("/") + t["file"], timeout=60) as r:
                status, body = r.status, r.read()
        except urllib.error.HTTPError as e:
            status, body = e.code, b""
        except urllib.error.URLError as e:
            raise CheckError(f"곡 {t['file']}을 받지 못함: {e.reason}") from e
        out.append(judge_music(t, status, body))
    return out


def check_music_files(tracks_path: str, folder: str) -> list[str]:
    """#182 서버: 버킷에서 내려받은 music/ 폴더에 catalog의 곡이 모두 있는지(배포 sync_music 직후, 서비스를 띄우기 전).
    판정은 judge_music과 같음 — 없으면 404처럼, 있으면 해시 확인(해시가 없는 곡은 실패)."""
    import os

    with open(tracks_path, encoding="utf-8") as f:
        data = json.load(f)
        tracks = data["tracks"] if isinstance(data, dict) else data
    if not tracks:
        raise CheckError(f"{tracks_path}에 곡이 없음")
    out = []
    for t in tracks:
        path = os.path.join(folder, os.path.basename(t["file"]))
        if os.path.isfile(path):
            with open(path, "rb") as f:
                out.append(judge_music(t, 200, f.read()))
        else:
            out.append(judge_music(t, 404, b""))
    return out


def main(argv: list[str]) -> int:
    try:
        cmd = argv[0]
        if cmd == "predict":
            print(judge_predict(int(argv[1]), argv[2], argv[3] if len(argv) > 3 and argv[3] else None))
        elif cmd == "eio-open":
            print(engineio_sid(argv[1]))
        elif cmd == "sio-connected":
            socketio_connected(argv[1])
            print("connected")
        elif cmd == "music":
            for line in check_music(argv[1], argv[2]):
                print(line)
        elif cmd == "music-files":
            for line in check_music_files(argv[1], argv[2]):
                print(line)
        elif cmd == "predict-body":
            print(json.dumps(PREDICT_BODY))
        else:
            raise CheckError(f"모르는 확인: {cmd}")
    except CheckError as e:
        print(f"실패: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
