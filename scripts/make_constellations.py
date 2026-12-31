"""별자리 선·이름(#232 ③)을 화면용 작은 JSON으로 바꾸기.

원본: d3-celestial(Olaf Frohn, BSD-3-Clause) data/constellations.lines.json·constellations.json
  https://github.com/ofrohn/d3-celestial — 88개 별자리(IAU 이름·약자), 선은 흔히 쓰는 막대 그림(IAU가 정한 것은 이름·경계뿐).
받은 두 파일의 경로를 인자로 준다(받기는 curl로 따로 — 이 스크립트는 읽기·바꾸기만).
  python -I scripts/make_constellations.py <lines.json> <constellations.json> web/public/stars/constellations.json
바꾸는 것: 경도 −180~180 → 적경 0~360, 소수 셋째 자리로 줄임, 이름은 한국어(ko). 선·자리는 그대로.
"""
import json
import sys


def ra(lon):
    return round(lon % 360, 3)


def main(lines_path, names_path, out_path):
    lines = json.load(open(lines_path, encoding="utf-8"))
    names = json.load(open(names_path, encoding="utf-8"))
    label = {}
    for f in names["features"]:
        p = f["properties"]
        lon, lat = f["geometry"]["coordinates"]
        # 뱀자리(Ser)는 머리·꼬리 두 조각이라 이름 자리도 둘 — 선 조각과 같은 순서로 하나씩 씀
        label.setdefault(f["id"], []).append({"ko": p["ko"], "la": p["name"], "at": [ra(lon), round(lat, 3)]})
    out = []
    for f in lines["features"]:
        n = label[f["id"]].pop(0) if len(label[f["id"]]) > 1 else label[f["id"]][0]
        segs = [[[ra(lon), round(lat, 3)] for lon, lat in seg] for seg in f["geometry"]["coordinates"]]
        out.append({"id": f["id"], "ko": n["ko"], "la": n["la"], "at": n["at"], "lines": segs})
    doc = {
        "source": "d3-celestial data/constellations.lines.json·constellations.json (Olaf Frohn)",
        "license": "BSD-3-Clause, Copyright (c) 2015, Olaf Frohn",
        "link": "https://github.com/ofrohn/d3-celestial",
        "fields": "id(IAU 약자), ko(한국어 이름), la(라틴 이름), at(이름 자리 [적경°, 적위°]), lines(선 [[적경°, 적위°], …])",
        "constellations": out,
    }
    with open(out_path, "w", encoding="utf-8", newline="\n") as fp:
        json.dump(doc, fp, ensure_ascii=False, separators=(",", ":"))
        fp.write("\n")
    print(len(out), "개 별자리")


if __name__ == "__main__":
    main(*sys.argv[1:4])
