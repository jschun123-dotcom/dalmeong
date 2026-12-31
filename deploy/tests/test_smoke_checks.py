"""계약: 서비스별 확인의 판정(이슈 #22, contracts-1A 2절 /predict, Socket.IO 연결). 기대값은 계약 문구에서."""
import functools
import hashlib
import http.server
import json
import re
import threading

import pytest

from deploy.smoke_checks import CheckError, check_music, check_music_files, engineio_sid, judge_music, judge_predict, main, socketio_connected

NOT_LOADED = json.dumps({"detail": {"code": "model_not_loaded", "model_version": "none"}})
OK_ONE = json.dumps({"model_version": "2026-11-23-01", "predictions": [{"kp": 4.912}]})


class TestPredict:
    def test_모델_없는_첫_배포는_503_model_not_loaded만_정상(self):
        assert judge_predict(503, NOT_LOADED, "none") == "none"
        assert judge_predict(503, NOT_LOADED, None) == "none"

    def test_다른_503은_실패(self):
        with pytest.raises(CheckError):
            judge_predict(503, json.dumps({"detail": {"code": "other"}}), "none")
        with pytest.raises(CheckError):
            judge_predict(503, "Service Unavailable", "none")

    def test_모델이_있어야_하는데_503이면_실패(self):
        with pytest.raises(CheckError):
            judge_predict(503, NOT_LOADED, "2026-11-23-01")

    def test_모델_있음은_200과_행_수만큼_숫자_kp_그리고_버전_일치(self):
        assert judge_predict(200, OK_ONE, "2026-11-23-01") == "2026-11-23-01"
        assert judge_predict(200, OK_ONE, None) == "2026-11-23-01"
        with pytest.raises(CheckError):
            judge_predict(200, OK_ONE, "2026-11-24-01")  # 다른 버전
        with pytest.raises(CheckError):
            judge_predict(200, OK_ONE, "none")  # 모델 없음이어야 하는데 답함

    @pytest.mark.parametrize("preds", [[], [{"kp": "4.9"}], [{"kp": True}], [{"kp": None}], [{"kp": 1}, {"kp": 2}]])
    def test_예측_모양이_틀리면_실패(self, preds):
        with pytest.raises(CheckError):
            judge_predict(200, json.dumps({"model_version": "v", "predictions": preds}), None)

    @pytest.mark.parametrize("raw", ["Infinity", "-Infinity", "1e309", "NaN"])
    def test_무한대_NaN_예측은_실패(self, raw):
        body = '{"model_version": "v", "predictions": [{"kp": %s}]}' % raw  # json.loads가 inf·nan으로 읽는 값
        with pytest.raises(CheckError):
            judge_predict(200, body, None)

    @pytest.mark.parametrize("status", [404, 422, 429, 500])
    def test_그_밖의_코드는_실패(self, status):
        with pytest.raises(CheckError):
            judge_predict(status, "{}", None)


class TestRoom:
    def test_engineio_열기_응답에서_sid(self):
        assert engineio_sid('0{"sid":"abc","upgrades":["websocket"],"pingInterval":25000}') == "abc"

    @pytest.mark.parametrize("body", ["", "<html>", '0{"upgrades":[]}', '0{"sid":""}', "40"])
    def test_열기_응답이_아니면_실패(self, body):
        with pytest.raises(CheckError):
            engineio_sid(body)

    def test_연결_확인_40과_sid(self):
        assert socketio_connected('40{"sid":"x1"}')
        assert socketio_connected('2\x1e40{"sid":"x1"}\x1e42["welcome",{}]')

    def test_거절_44나_확인_없음은_실패(self):
        with pytest.raises(CheckError):
            socketio_connected('44{"message":"room full"}')
        with pytest.raises(CheckError):
            socketio_connected("2")


SONG = b"OggS fake song bytes"
TRACK = {"file": "/music/a.ogg", "sha256": hashlib.sha256(SONG).hexdigest()}


class TestMusic:
    """#205: 곡 파일이 web 이미지에 있어 200, 내용은 tracks.json의 SHA-256과 같아야 한다."""

    def test_200이고_해시가_같으면_통과(self):
        assert "해시 일치" in judge_music(TRACK, 200, SONG)

    def test_404면_실패(self):
        with pytest.raises(CheckError, match="404"):
            judge_music(TRACK, 404, b"")

    def test_200이어도_다른_파일이면_실패(self):
        with pytest.raises(CheckError, match="SHA-256"):
            judge_music(TRACK, 200, b"<html>index</html>")

    @pytest.mark.parametrize("sha", [None, "", "abc", 123])
    def test_해시가_고정되지_않은_곡은_소리_파일이어도_실패(self, sha):  # #182 Codex 8320bf0
        t = {**TRACK, "sha256": sha}
        for body in (SONG, b"OggS", b"ID3\x04rest", b"\xff\xfbrest"):
            with pytest.raises(CheckError, match="고정되지 않음"):
                judge_music(t, 200, body)

    def test_잘린_곡은_실패(self):  # #182 Codex 8320bf0: 머리 "OggS"만 남은 파일
        for body in (SONG[:4], SONG[:-1]):
            with pytest.raises(CheckError, match="SHA-256"):
                judge_music(TRACK, 200, body)

    @pytest.fixture
    def site(self, tmp_path):
        """tmp_path를 내주는 작은 HTTP 서버(caddy file_server 대신)."""
        class Quiet(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *a):
                pass

        handler = functools.partial(Quiet, directory=str(tmp_path))
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        yield tmp_path, f"http://127.0.0.1:{srv.server_port}"
        srv.shutdown()

    def test_check_music_곡이_있으면_통과_없으면_실패(self, site, tmp_path_factory):
        root, base = site
        tracks = tmp_path_factory.mktemp("t") / "tracks.json"
        tracks.write_text(json.dumps([TRACK]), encoding="utf-8")
        with pytest.raises(CheckError, match="404"):
            check_music(str(tracks), base)
        (root / "music").mkdir()
        (root / "music" / "a.ogg").write_bytes(SONG)
        assert len(check_music(str(tracks), base)) == 1

    def test_곡_목록이_비면_실패(self, tmp_path):
        tracks = tmp_path / "tracks.json"
        tracks.write_text("[]", encoding="utf-8")
        with pytest.raises(CheckError):
            check_music(str(tracks), "http://127.0.0.1:9")

    def test_저장소_tracks_json은_곡마다_file과_sha256이_있음(self):
        from pathlib import Path

        tracks = json.loads((Path(__file__).resolve().parents[2] / "web/music/catalog.json").read_text(encoding="utf-8"))["tracks"]
        assert tracks
        for t in tracks:
            assert t["file"].startswith("/music/")
            # #182: 곡마다 64자 해시 필수(11/23 48곡 채움 — Commons sha1·크기 확인, 변환본은 두 번 받아 같은 값). null이면 배포 빌드가 막힘
            assert re.fullmatch(r"[0-9a-f]{64}", t["sha256"] or ""), t["track_id"]
            if "download_url" in t:
                assert t["download_url"].startswith("https://")
            else:  # #202: 저장소에 직접 넣은 곡 — 파일이 있고 해시가 같아야 함(빌드 때 외부에서 받지 않음)
                import hashlib

                f = Path(__file__).resolve().parents[2] / "web/public" / t["file"].lstrip("/")
                assert f.is_file(), t["file"]
                assert hashlib.sha256(f.read_bytes()).hexdigest() == t["sha256"], t["file"]


def test_명령줄은_실패면_1_통과면_0(capsys):
    assert main(["predict", "503", NOT_LOADED, "none"]) == 0
    assert main(["predict", "500", "{}", ""]) == 1
    assert "실패" in capsys.readouterr().err


class TestMusicFiles:
    """#182 서버: sync_music 직후 music/ 폴더를 곡 목록으로 확인(판정은 judge_music과 같음)."""

    def _catalog(self, tmp_path, tracks):
        p = tmp_path / "catalog.json"
        p.write_text(json.dumps({"channels": [], "tracks": tracks}), encoding="utf-8")
        return str(p)

    def test_모든_곡이_있으면_통과(self, tmp_path):
        d = tmp_path / "music"
        d.mkdir()
        (d / "a.ogg").write_bytes(SONG)
        (d / "b.ogg").write_bytes(b"OggS\x00new")
        b = {**TRACK, "file": "/music/b.ogg", "sha256": hashlib.sha256(b"OggS\x00new").hexdigest()}
        out = check_music_files(self._catalog(tmp_path, [{**TRACK, "file": "/music/a.ogg"}, b]), str(d))
        assert len(out) == 2 and all("해시 일치" in line for line in out)

    def test_해시가_null인_곡이_하나라도_있으면_실패(self, tmp_path):  # #182 Codex 8320bf0
        d = tmp_path / "music"
        d.mkdir()
        (d / "a.ogg").write_bytes(SONG)
        (d / "b.ogg").write_bytes(b"OggS")
        cat = self._catalog(tmp_path, [{**TRACK, "file": "/music/a.ogg"}, {**TRACK, "file": "/music/b.ogg", "sha256": None}])
        with pytest.raises(CheckError, match="고정되지 않음"):
            check_music_files(cat, str(d))
        assert main(["music-files", cat, str(d)]) == 1

    def test_잘린_곡이_있으면_실패(self, tmp_path):  # #182 Codex 8320bf0
        d = tmp_path / "music"
        d.mkdir()
        (d / "a.ogg").write_bytes(SONG[:4])
        with pytest.raises(CheckError, match="SHA-256"):
            check_music_files(self._catalog(tmp_path, [{**TRACK, "file": "/music/a.ogg"}]), str(d))

    def test_빠진_곡이_있으면_실패(self, tmp_path):
        d = tmp_path / "music"
        d.mkdir()
        cat = self._catalog(tmp_path, [{**TRACK, "file": "/music/a.ogg"}])
        with pytest.raises(CheckError, match="404"):
            check_music_files(cat, str(d))

    def test_해시가_다르면_실패(self, tmp_path):
        d = tmp_path / "music"
        d.mkdir()
        (d / "a.ogg").write_bytes(b"OggS-other")
        cat = self._catalog(tmp_path, [{**TRACK, "file": "/music/a.ogg"}])
        with pytest.raises(CheckError, match="SHA-256"):
            check_music_files(cat, str(d))

    def test_곡_목록이_비면_실패(self, tmp_path):
        with pytest.raises(CheckError, match="곡이 없음"):
            check_music_files(self._catalog(tmp_path, []), str(tmp_path))
