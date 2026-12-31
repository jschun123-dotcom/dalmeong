"""데이터 이해(EDA, #54): 기반 묶음의 결측·분포·상관·시차·연도별 드리프트·특성 중요도를 그림 8장과 숫자로 남긴다.

사용 (README 순서로 묶음을 만든 뒤, 약 1분):
    OMP_NUM_THREADS=4 uv run --group train --group eda python -m training.eda \
        artifacts/base/features_targets.csv incoming/base_raw training/reports

- 입력: features_targets.csv(3시간 블록 표), 원자료 폴더(시차 상관에 OMNI 시간값을 씀)
- 출력: <out>/eda/*.png(그림 8장), <out>/eda/numbers.json(그림에 쓴 숫자 전부), <out>/eda.md(숫자를 채운 보고서)
- 재현: 학습 설정은 train.HGB_PARAMS(결정적), 순열 중요도 시드 0. 버전·글꼴은 numbers.json에 남긴다.
- 모델 이름: "옛 모델" = 1995~2015로 한 번 학습하고 고정(train.py의 검증용 모델과 같음),
  "해마다 재학습" = 평가하는 해 Y 바로 앞(t < Y년 1월 1일)까지로 다시 학습. 고정 시험 구간(2020~2025)은 운영 게이트처럼
  학습에서 빼므로, 2021년 이후의 재학습은 t < 2020 모델(train.py의 첫 모델과 같은 행)과 같다.
"""
import json
import sys
from pathlib import Path

import numpy as np

from training import rules
from training.build_base import gse_to_gsm_bz, read_csv, read_omni
from training.fetch_base import sha256
from training.train import HGB_PARAMS, fit

SEED = 0
YEARS = np.arange(1995, 2026)
LAGS_H = np.arange(-2, 13)  # 시차(시간): 태양풍 시간값이 예보 시각 t보다 L시간 앞에서 끝남. 음수 = 목표 블록 안(예보 때는 아직 없음)
PSI_BINS = 10
REF_END = rules.TRAIN_END  # 분포 이동(PSI)의 기준 = 학습 구간 1995~2015
LABEL = {"v": "속도 v", "n": "밀도 n", "bz_gsm": "Bz (GSM)", "bt": "세기 Bt", "kp_prev": "한 블록 전 Kp", "kp_target": "정답 Kp"}
UNIT = {"v": "km/s", "n": "/cm³", "bz_gsm": "nT", "bt": "nT", "kp_prev": "", "kp_target": ""}

# 색(dataviz 기본 팔레트, 밝은 바탕). 범주색은 이 순서로만 쓴다
SURFACE, INK, INK2, GRID = "#fcfcfb", "#0b0b0b", "#52514e", "#e4e3df"
CAT = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#6250d6"]
SPLIT_SHADE = {"train": "#f1f0ec", "val": "#e9eef6", "test": "#fbeee6"}
FONTS = ["Apple SD Gothic Neo", "AppleGothic", "NanumGothic", "Nanum Gothic", "Noto Sans CJK KR", "Noto Sans KR", "Malgun Gothic"]


def setup_matplotlib() -> str:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib import font_manager as fm

    have = {f.name for f in fm.fontManager.ttflist}
    font = next((f for f in FONTS if f in have), "DejaVu Sans")
    plt.rcParams.update({
        "font.family": font, "axes.unicode_minus": False, "figure.dpi": 100, "savefig.dpi": 100,
        "figure.facecolor": SURFACE, "axes.facecolor": SURFACE, "savefig.facecolor": SURFACE,
        "axes.edgecolor": GRID, "axes.labelcolor": INK2, "xtick.color": INK2, "ytick.color": INK2,
        "text.color": INK, "axes.titlesize": 13, "axes.titleweight": "bold", "axes.labelsize": 10.5,
        "xtick.labelsize": 9.5, "ytick.labelsize": 9.5, "legend.fontsize": 9.5, "legend.frameon": False,
        "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.6, "axes.axisbelow": True,
        "axes.spines.top": False, "axes.spines.right": False, "lines.linewidth": 2,
    })
    return font


def year_of(t: np.ndarray) -> np.ndarray:
    return t.astype("datetime64[Y]").astype(int) + 1970


def spearman(a: np.ndarray, b: np.ndarray) -> float:
    from scipy.stats import spearmanr

    ok = np.isfinite(a) & np.isfinite(b)
    return float(spearmanr(a[ok], b[ok]).statistic)


def psi(ref: np.ndarray, cur: np.ndarray, bins: int = PSI_BINS) -> float:
    """분포 이동 지수 PSI = Σ (cur − ref)·ln(cur/ref), 기준 분포의 분위수 칸. 0.1 미만 작음, 0.25 이상 큼(흔한 기준)."""
    ref, cur = ref[np.isfinite(ref)], cur[np.isfinite(cur)]
    edges = np.unique(np.quantile(ref, np.linspace(0, 1, bins + 1)))
    edges[0], edges[-1] = -np.inf, np.inf
    r = np.histogram(ref, edges)[0] / len(ref)
    c = np.histogram(cur, edges)[0] / len(cur)
    r, c = np.clip(r, 1e-4, None), np.clip(c, 1e-4, None)
    return float(np.sum((c - r) * np.log(c / r)))


def shade_splits(ax, ymin=None, ymax=None) -> None:
    """연도 축 그림에 학습·검증·시험 구간을 옅게 칠한다."""
    for name, (a, b) in {"train": (1994.5, 2015.5), "val": (2015.5, 2019.5), "test": (2019.5, 2025.5)}.items():
        ax.axvspan(a, b, color=SPLIT_SHADE[name], zorder=0, lw=0)
    ax.set_xlim(1994.5, 2025.5)


def split_labels(ax) -> None:
    y = ax.get_ylim()[1]
    for x, s in [(2009, "학습 1995~2015"), (2017.5, "검증"), (2022.5, "시험 2020~2025")]:
        ax.text(x, y, s, ha="center", va="bottom", fontsize=9, color=INK2)


def save(fig, path: Path) -> None:
    fig.savefig(path, bbox_inches="tight", pad_inches=0.15)
    import matplotlib.pyplot as plt

    plt.close(fig)


# ── 계산 ──────────────────────────────────────────────────────────────


def retrain_rows(t: np.ndarray, part: np.ndarray, ok: np.ndarray, year: int) -> np.ndarray:
    """해마다 재학습의 학습 행: 평가하는 해 직전(t < year년 1월 1일)까지, 고정 시험 구간은 빼고(ARCHITECTURE 5-1, 운영 게이트와 같은 분할)."""
    return ok & (t < np.datetime64(f"{year}-01-01T00", "h")) & (part != "test")


def hourly_lag_corr(raw: Path, t_blocks: np.ndarray, kp_target: np.ndarray) -> dict:
    """태양풍 시간값을 0~12시간 앞으로 밀며 목표 블록 Kp와 스피어만 상관. 시차 L: 시간값 [t−L−1, t−L) ↔ 목표 [t, t+3h)."""
    omni = read_omni(list(raw.glob("omni_hour_*.csv")))
    omni["bz_gsm"] = gse_to_gsm_bz(omni["t"], omni["by_gse"], omni["bz_gse"])
    omni["bt"] = omni["F"]
    th = t_blocks.astype("datetime64[h]").astype(np.int64)
    idx = {h: i for i, h in enumerate(omni["t"].tolist())}
    out = {}
    for var in ["v", "n", "bz_gsm", "bt"]:
        col = omni[var]
        rho = []
        for L in LAGS_H:
            pos = np.array([idx.get(h, -1) for h in (th - L - 1).tolist()])
            x = np.where(pos >= 0, col[np.clip(pos, 0, None)], np.nan)
            rho.append(spearman(x, kp_target))
        out[var] = rho
    return out


def main(csv: str, raw: str, out: str) -> None:
    import matplotlib
    import scipy
    import sklearn
    from sklearn.inspection import permutation_importance

    font = setup_matplotlib()
    import matplotlib.pyplot as plt

    outd = Path(out)
    figd = outd / "eda"
    figd.mkdir(parents=True, exist_ok=True)
    d = read_csv(Path(csv))
    t = d["t"]
    yr = year_of(t)
    X = np.column_stack([d[c] for c in rules.FEATURES]).astype(np.float32)
    y = d[rules.TARGET].astype(np.float32)
    part = rules.split_of(t)
    ok = rules.complete_rows(X, y)
    storm = rules.storm_rows(y)
    num: dict = {"dataset_sha256": sha256(Path(csv)), "rows": int(len(y)), "complete_rows": int(ok.sum()), "t_first": str(t[0]), "t_last": str(t[-1])}

    # 1) 결측: 연도별 변수마다 결측 비율(%)
    miss_vars = ["v", "n", "bz_gsm", "bt"]
    miss = np.array([[100 * np.isnan(d[v][yr == Y]).mean() for Y in YEARS] for v in miss_vars])
    num["missing_pct_by_year"] = {v: {int(Y): round(float(miss[i, j]), 2) for j, Y in enumerate(YEARS)}
                                  for i, v in enumerate(miss_vars)}
    num["missing_pct_total"] = {v: round(float(100 * np.isnan(d[v]).mean()), 2) for v in miss_vars}
    num["incomplete_pct_by_year_max"] = {"year": int(YEARS[np.argmax([100 * (~ok[yr == Y]).mean() for Y in YEARS])]),
                                         "pct": round(float(max(100 * (~ok[yr == Y]).mean() for Y in YEARS)), 2)}
    fig, ax = plt.subplots(figsize=(10, 2.9))
    im = ax.imshow(miss, aspect="auto", cmap="Blues", vmin=0, vmax=max(5, float(np.ceil(miss.max()))),
                   extent=(YEARS[0] - 0.5, YEARS[-1] + 0.5, len(miss_vars) - 0.5, -0.5))
    ax.set_yticks(range(len(miss_vars)), [LABEL[v] for v in miss_vars])
    ax.grid(False)
    for i in range(len(miss_vars)):
        for j, Y in enumerate(YEARS):
            if miss[i, j] >= 1:
                ax.text(Y, i, f"{miss[i, j]:.0f}", ha="center", va="center", fontsize=7.5,
                        color="white" if miss[i, j] > 0.6 * im.get_clim()[1] else INK)
    fig.colorbar(im, ax=ax, label="결측 %", pad=0.01)
    ax.set_title("연도별 태양풍 결측 비율 (3시간 블록, 1% 이상만 숫자)", loc="left")
    save(fig, figd / "1_missing_by_year.png")

    # 2) 분포와 폭풍 불균형
    yy = y[np.isfinite(y)]
    num["storm_pct_all"] = round(float(100 * (yy >= rules.STORM_KP).mean()), 2)
    num["storm_blocks_all"] = int((yy >= rules.STORM_KP).sum())
    num["kp_quantiles"] = {q: round(float(np.quantile(yy, q / 100)), 2) for q in [50, 90, 99]}
    vals, counts = np.unique(np.round(yy * 3) / 3, return_counts=True)
    fig, ax = plt.subplots(figsize=(10, 3.6))
    colors = [CAT[1] if v >= rules.STORM_KP - 1e-6 else CAT[0] for v in vals]
    ax.bar(vals, 100 * counts / counts.sum(), width=0.28, color=colors, edgecolor=SURFACE, linewidth=1)
    ax.set_yscale("log")
    ax.set_xlabel("다음 3시간 Kp (정답)")
    ax.set_ylabel("블록 비율 % (로그 눈금)")
    ax.axvline(rules.STORM_KP - 1 / 6, color=INK2, lw=1, ls="--")
    ax.text(rules.STORM_KP + 0.1, 3,
            f"폭풍 Kp ≥ 5: 전체의 {num['storm_pct_all']:.1f}%\n({num['storm_blocks_all']:,}개 / {len(yy):,}개)",
            color=INK, fontsize=10.5)
    ax.set_title("Kp 분포: 폭풍은 드물다", loc="left")
    save(fig, figd / "2_kp_distribution.png")

    # 3) 상관 (스피어만: n·v가 한쪽으로 치우쳐 순위 상관으로)
    cols = rules.FEATURES + [rules.TARGET]
    C = np.array([[spearman(d[a][ok], d[b][ok]) for b in cols] for a in cols])
    num["spearman_matrix"] = {a: {b: round(float(C[i, j]), 3) for j, b in enumerate(cols)} for i, a in enumerate(cols)}
    num["spearman_with_target"] = {c: round(float(C[i, -1]), 3) for i, c in enumerate(cols[:-1])}
    fig, ax = plt.subplots(figsize=(6.6, 5.4))
    from matplotlib.colors import LinearSegmentedColormap

    div = LinearSegmentedColormap.from_list("div", ["#2a78d6", "#f1f0ec", "#eb6834"])
    im = ax.imshow(C, cmap=div, vmin=-1, vmax=1)
    ax.set_xticks(range(len(cols)), [LABEL[c] for c in cols], rotation=30, ha="right")
    ax.set_yticks(range(len(cols)), [LABEL[c] for c in cols])
    ax.grid(False)
    for i in range(len(cols)):
        for j in range(len(cols)):
            ax.text(j, i, f"{C[i, j] + 0.0:.2f}".replace("-0.00", "0.00"), ha="center", va="center", fontsize=9, color=INK)
    fig.colorbar(im, ax=ax, label="스피어만 상관", fraction=0.046, pad=0.03)
    ax.set_title("입력 5개와 정답 Kp의 상관", loc="left")
    save(fig, figd / "3_correlation.png")

    # 4) 시차 상관 (OMNI 시간값)
    lag = hourly_lag_corr(Path(raw), t, y)
    num["lag_spearman"] = {v: {int(L): round(r, 3) for L, r in zip(LAGS_H, lag[v])} for v in lag}
    num["lag_peak_h"] = {v: int(LAGS_H[int(np.argmax(np.abs(lag[v])))]) for v in lag}
    fig, ax = plt.subplots(figsize=(10, 4))
    ax.axvspan(LAGS_H[0] - 0.3, -0.5, color="#f1f0ec", lw=0, zorder=0)
    ax.axvspan(-0.5, 2.5, color="#e9eef6", lw=0, zorder=0)
    for i, v in enumerate(["v", "bt", "n", "bz_gsm"]):
        r = np.abs(lag[v])
        ax.plot(LAGS_H, r, color=CAT[i], marker="o", ms=4, label=LABEL[v])
        nudge = {"n": -0.012, "bz_gsm": 0.012}.get(v, 0)
        ax.text(LAGS_H[-1] + 0.25, r[-1] + nudge, LABEL[v], color=INK2, va="center", fontsize=9.5)
    ax.set_xlim(LAGS_H[0] - 0.3, LAGS_H[-1] + 2.2)
    ax.set_xticks(LAGS_H)
    ax.set_xlabel("시차 L (시간): 예보 시각 t보다 L시간 앞에서 끝나는 1시간 평균")
    ax.set_ylabel("|스피어만 상관| (Bz는 음의 상관)")
    ax.set_ylim(0, 0.62)
    ax.text(-1.5, 0.13, "목표 블록 안\n(예보 때 없음)", ha="center", va="bottom", fontsize=8.5, color=INK2)
    ax.text(1, 0.13, "모델 입력\n[t-3h, t)", ha="center", va="bottom", fontsize=8.5, color=INK2)
    ax.legend(loc="upper right", ncols=4, bbox_to_anchor=(1, -0.18))
    ax.set_title("태양풍이 얼마나 늦게 Kp에 반영되나", loc="left")
    save(fig, figd / "4_lag_correlation.png")

    # 5) 연도별: 태양 주기
    per_year = {}
    for Y in YEARS:
        m = (yr == Y) & np.isfinite(y)
        vv = d["v"][(yr == Y) & np.isfinite(d["v"])]
        per_year[int(Y)] = {"kp_mean": float(np.mean(y[m])), "storm_pct": float(100 * storm[m].mean()),
                            "storm_blocks": int(storm[m].sum()), "v_median": float(np.median(vv)),
                            "v_q25": float(np.quantile(vv, 0.25)), "v_q75": float(np.quantile(vv, 0.75))}
    num["per_year"] = {Y: {k: round(v, 3) for k, v in r.items()} for Y, r in per_year.items()}
    fig, axs = plt.subplots(3, 1, figsize=(10, 7.2), sharex=True, gridspec_kw={"hspace": 0.28})
    sp = np.array([per_year[int(Y)]["storm_pct"] for Y in YEARS])
    km = np.array([per_year[int(Y)]["kp_mean"] for Y in YEARS])
    vm = np.array([per_year[int(Y)]["v_median"] for Y in YEARS])
    v25 = np.array([per_year[int(Y)]["v_q25"] for Y in YEARS])
    v75 = np.array([per_year[int(Y)]["v_q75"] for Y in YEARS])
    for ax in axs:
        shade_splits(ax)
    axs[0].bar(YEARS, sp, width=0.7, color=CAT[1])
    axs[0].set_ylabel("폭풍 비율 %")
    axs[0].set_title("해마다 다른 우주 날씨: 태양 활동 약 11년 주기", loc="left", pad=22)
    split_labels(axs[0])
    for Y in [int(YEARS[np.argmax(np.where(YEARS < 2008, sp, -1))]), int(YEARS[np.argmax(np.where((YEARS > 2008) & (YEARS < 2019), sp, -1))]),
              int(YEARS[np.argmax(np.where(YEARS > 2019, sp, -1))])]:
        axs[0].text(Y, per_year[Y]["storm_pct"], f"{per_year[Y]['storm_pct']:.1f}%", ha="center", va="bottom", fontsize=8.5)
    axs[1].plot(YEARS, km, color=CAT[0], marker="o", ms=4)
    axs[1].set_ylabel("Kp 평균")
    axs[2].fill_between(YEARS, v25, v75, color=CAT[2], alpha=0.18, lw=0)
    axs[2].plot(YEARS, vm, color=CAT[2], marker="o", ms=4)
    axs[2].set_ylabel("태양풍 속도 km/s\n(중앙값, 띠 = 25~75%)")
    axs[2].set_xticks(np.arange(1995, 2026, 5))
    save(fig, figd / "5_drift_solar_cycle.png")

    # 6) 옛 모델 vs 해마다 재학습: 연도별 오차
    old = fit(X[(part == "train") & ok], y[(part == "train") & ok])
    pred_old = old.predict(X[ok])
    yo, yro, sto = y[ok], yr[ok], storm[ok]
    pers = rules.persistence(X[ok])
    rows = {}
    for Y in YEARS[1:]:
        m = yro == Y
        r = {"old": rules.rmse(pred_old[m], yo[m]), "persistence": rules.rmse(pers[m], yo[m]),
             "storm_blocks": int(sto[m].sum())}
        if sto[m].sum() >= 20:
            r["old_storm"] = rules.rmse(pred_old[m & sto], yo[m & sto])
        if Y >= 2016:
            tr = retrain_rows(t, part, ok, int(Y))
            new = fit(X[tr], y[tr])
            pn = new.predict(X[ok][m])
            r["retrained"] = rules.rmse(pn, yo[m])
            if sto[m].sum() >= 20:
                r["retrained_storm"] = rules.rmse(pn[sto[m]], yo[m & sto])
        rows[int(Y)] = r
    num["yearly_rmse"] = {Y: {k: (round(v, 4) if isinstance(v, float) else v) for k, v in r.items()} for Y, r in rows.items()}
    ys = np.array(list(rows))
    fig, axs = plt.subplots(2, 1, figsize=(10, 7), sharex=True, gridspec_kw={"hspace": 0.42})
    for ax in axs:
        shade_splits(ax)
    axs[0].plot(ys, [rows[Y]["persistence"] for Y in ys], color=INK2, ls="--", lw=1.5, label="지속성(직전 Kp 그대로)")
    axs[0].plot(ys, [rows[Y]["old"] for Y in ys], color=CAT[0], marker="o", ms=4, label="옛 모델(1995~2015로 학습, 고정)")
    yr_new = [Y for Y in ys if "retrained" in rows[Y]]
    axs[0].plot(yr_new, [rows[Y]["retrained"] for Y in yr_new], color=CAT[1], marker="o", ms=5, label="해마다 재학습(그해 직전까지, 시험 구간 제외)")
    axs[0].set_ylabel("RMSE (전체)")
    axs[0].set_title("오차는 태양 활동 따라 출렁이고, 해마다 재학습해도 거의 같다", loc="left", pad=22)
    split_labels(axs[0])
    axs[0].legend(loc="upper left", ncols=3, fontsize=9, bbox_to_anchor=(0, -0.04))
    ys_s = [Y for Y in ys if "old_storm" in rows[Y]]
    axs[1].plot(ys_s, [rows[Y]["old_storm"] for Y in ys_s], color=CAT[0], marker="o", ms=4, label="옛 모델")
    yr_ns = [Y for Y in ys_s if "retrained_storm" in rows[Y]]
    axs[1].plot(yr_ns, [rows[Y]["retrained_storm"] for Y in yr_ns], color=CAT[1], marker="o", ms=5, label="해마다 재학습")
    axs[1].set_ylabel("폭풍 블록 RMSE\n(폭풍 20개 이상인 해)")
    axs[1].legend(loc="upper left", ncols=2, fontsize=9, bbox_to_anchor=(0, -0.08))
    axs[1].set_xticks(np.arange(1995, 2026, 5))
    axs[1].tick_params(labelbottom=True)
    axs[0].text(2005, axs[0].get_ylim()[0], "학습에 쓴 해(참고)", ha="center", va="bottom", fontsize=8.5, color=INK2)
    save(fig, figd / "6_drift_error.png")

    # 7) 분포 이동(PSI): 학습 구간 대비 해마다
    ref = t < REF_END
    shift = {c: [psi(d[c][ref], d[c][yr == Y]) for Y in YEARS] for c in cols}
    num["psi"] = {c: {int(Y): round(s, 3) for Y, s in zip(YEARS, shift[c])} for c in cols}
    fig, ax = plt.subplots(figsize=(10, 4.2))
    shade_splits(ax)
    order = ["v", "bt", "n", "bz_gsm", "kp_prev"]
    for i, c in enumerate(order):
        ax.plot(YEARS, shift[c], color=CAT[i], marker="o", ms=3.5, lw=1.8, label=LABEL[c])
    ax.axhline(0.1, color=INK2, lw=0.8, ls=":")
    ax.axhline(0.25, color=INK2, lw=0.8, ls="--")
    box = {"facecolor": SURFACE, "edgecolor": "none", "pad": 1}
    ax.text(2012.5, 0.1, "0.1 작은 이동", va="center", ha="center", fontsize=8.5, color=INK2, bbox=box)
    ax.text(2012.5, 0.25, "0.25 큰 이동", va="center", ha="center", fontsize=8.5, color=INK2, bbox=box)
    ax.set_ylabel("PSI (학습 구간 1995~2015 대비)")
    ax.set_title("입력 분포가 해마다 움직인다", loc="left", pad=22)
    split_labels(ax)
    ax.legend(loc="upper right", ncols=5, bbox_to_anchor=(1, -0.1))
    ax.set_xticks(np.arange(1995, 2026, 5))
    save(fig, figd / "7_drift_shift.png")

    # 8) 순열 중요도: 첫 모델(t < 2020)을 시험 구간(2020~2025)에서, 전체·폭풍 따로
    first_tr = ((part == "train") | (part == "val")) & ok
    first = fit(X[first_tr], y[first_tr])
    te = (part == "test") & ok
    pf = first.predict(X[te])
    num["first_model_test_rmse"] = {"all": round(rules.rmse(pf, y[te]), 4),
                                    "storm": round(rules.rmse(pf[storm[te]], y[te][storm[te]]), 4)}
    st_total, st_eval = rules.storm_set(part, X, y)
    num["storm_set"] = {"total": int(st_total.sum()), "evaluated": int(st_eval.sum())}
    imp = {}
    for name, m in [("all", te), ("storm", te & storm)]:
        r = permutation_importance(first, X[m], y[m], scoring="neg_root_mean_squared_error", n_repeats=10, random_state=SEED)
        imp[name] = {"mean": r.importances_mean.tolist(), "std": r.importances_std.tolist(), "rows": int(m.sum())}
    num["permutation_importance"] = {k: {"rows": v["rows"], **{f: round(v["mean"][i], 4) for i, f in enumerate(rules.FEATURES)}}
                                     for k, v in imp.items()}
    fig, axs = plt.subplots(1, 2, figsize=(10, 3.8), gridspec_kw={"wspace": 0.45})
    order_i = np.argsort(imp["all"]["mean"])
    for ax, name, title, col in [(axs[0], "all", f"시험 구간 전체 ({imp['all']['rows']:,}개)", CAT[0]),
                                 (axs[1], "storm", f"폭풍 블록만 ({imp['storm']['rows']}개)", CAT[1])]:
        mean = np.array(imp[name]["mean"])[order_i]
        std = np.array(imp[name]["std"])[order_i]
        ax.barh(range(len(order_i)), mean, xerr=std, color=col, height=0.6, error_kw={"ecolor": INK2, "lw": 1})
        ax.set_yticks(range(len(order_i)), [LABEL[rules.FEATURES[i]] for i in order_i])
        lo = min(0.0, float(min(mean - std))) * 1.4
        ax.axvline(0, color=INK2, lw=0.8)
        for k, m_ in enumerate(mean):
            ax.text(max(m_, 0) + std[k] + 0.01, k, f"{m_:+.2f}", va="center", fontsize=9)
        ax.set_xlim(lo, max(mean + std) * 1.3)
        ax.set_xlabel("섞었을 때 RMSE 증가")
        ax.set_title(title, loc="left", fontsize=11)
        ax.grid(axis="y", visible=False)
    fig.suptitle("모델은 무엇을 많이 보나 (순열 중요도, 10번 평균)", x=0.07, ha="left", fontsize=13, fontweight="bold", y=1.02)
    save(fig, figd / "8_importance.png")

    num["versions"] = {"python": sys.version.split()[0], "numpy": np.__version__, "scikit-learn": sklearn.__version__,
                       "scipy": scipy.__version__, "matplotlib": matplotlib.__version__, "font": font}
    num["settings"] = {"hgb_params": HGB_PARAMS, "permutation_seed": SEED, "permutation_repeats": 10, "psi_bins": PSI_BINS}
    write_outputs(outd, num)
    print(json.dumps({k: v for k, v in num.items() if k not in ("per_year", "yearly_rmse", "psi", "lag_spearman")},
                     indent=1, ensure_ascii=False))


# ── 보고서(eda.md): numbers.json만으로 만든다 ─────────────────────────


def _pm(x: float, nd: int = 3) -> str:
    s = f"{x:+.{nd}f}"
    return s[1:] if float(s) == 0 else s


def render_report(num: dict) -> str:
    """numbers.json(JSON으로 한 번 바꾼 꼴, 키는 문자열)에서 보고서 eda.md를 만든다. 숫자는 모두 num에서 계산한다."""
    lab = LABEL
    py = {int(Y): r for Y, r in num["per_year"].items()}
    yr = {int(Y): r for Y, r in num["yearly_rmse"].items()}
    ys = sorted(yr)
    old = np.array([yr[Y]["old"] for Y in ys])
    kpm = np.array([py[Y]["kp_mean"] for Y in ys])
    spc = np.array([py[Y]["storm_pct"] for Y in ys])
    test_y = [Y for Y in ys if Y >= 2020]
    train_y = [Y for Y in ys if Y < 2016]
    re_y = [Y for Y in ys if "retrained" in yr[Y]]
    d_all = [yr[Y]["retrained"] - yr[Y]["old"] for Y in re_y]
    d_st = [yr[Y]["retrained_storm"] - yr[Y]["old_storm"] for Y in re_y if "retrained_storm" in yr[Y]]
    gain = [yr[Y]["persistence"] - yr[Y]["old"] for Y in ys]
    sp = num["spearman_with_target"]
    sm = num["spearman_matrix"]
    pairs = sorted(((a, b, sm[a][b]) for i, a in enumerate(rules.FEATURES) for b in rules.FEATURES[i + 1:]),
                   key=lambda p: -abs(p[2]))[:3]
    lag = {v: {int(L): r for L, r in d.items()} for v, d in num["lag_spearman"].items()}
    bz_peak = num["lag_peak_h"]["bz_gsm"]
    mpy = {v: {int(Y): p for Y, p in d.items()} for v, d in num["missing_pct_by_year"].items()}
    heavy = [(v, Y, p) for v in mpy for Y, p in sorted(mpy[v].items()) if p >= 5]
    ps = {c: {int(Y): s for Y, s in d.items()} for c, d in num["psi"].items()}
    big = sorted({Y for c in rules.FEATURES for Y, s in ps[c].items() if s >= 0.25})
    imp = num["permutation_importance"]
    fm = num["first_model_test_rmse"]
    ss = num["storm_set"]
    peaks = sorted(py, key=lambda Y: -py[Y]["storm_pct"])[:3]
    lows = sorted(py, key=lambda Y: py[Y]["storm_pct"])[:3]
    ver = num["versions"]
    st = num["settings"]
    r_kp, r_storm = np.corrcoef(old, kpm)[0, 1], np.corrcoef(old, spc)[0, 1]
    # 옛 모델이 학습하지 않은 해(검증·시험 구간)만: 학습에 쓴 해의 오차가 섞이지 않게(Codex fa604b3 지적)
    unseen = np.array([Y >= 2016 for Y in ys])
    unseen_y = [Y for Y in ys if Y >= 2016]
    u_kp, u_storm = np.corrcoef(old[unseen], kpm[unseen])[0, 1], np.corrcoef(old[unseen], spc[unseen])[0, 1]

    def imp_line(k: str) -> str:
        order = sorted(rules.FEATURES, key=lambda f: -imp[k][f])
        return ", ".join(f"{lab[f]} {imp[k][f]:+.2f}" for f in order)

    def big_year(Y: int) -> str:
        top = sorted(rules.FEATURES, key=lambda c: -ps[c][Y])[:2]
        return f"{Y}년(" + ", ".join(f"{lab[c]} {ps[c][Y]:.2f}" for c in top) + ")"

    sha = num["dataset_sha256"]
    lines = [
        "# 데이터 이해(EDA) — 기반 묶음 1995~2025 (#54)",
        "",
        "> 이 파일은 `training/eda.py`가 `eda/numbers.json`의 숫자로 만든다(손으로 고치지 않음). 숫자는 [확인], 해석은 [추론].",
        "",
        f"- 자료: `features_targets.csv` sha256 `{sha[:8]}…{sha[-4:]}`, 3시간 블록 {num['rows']:,}개"
        f"({num['t_first']} ~ {num['t_last']}), 입력 5개와 정답이 모두 있는 행 {num['complete_rows']:,}개",
        "- 다시 만들기: `OMP_NUM_THREADS=4 uv run --group train --group eda python -m training.eda "
        "artifacts/base/features_targets.csv incoming/base_raw training/reports` → 그림 8장, `eda/numbers.json`, 이 `eda.md`",
        f"- 설정: 학습 `train.HGB_PARAMS`(결정적), 순열 중요도 시드 {st['permutation_seed']}·{st['permutation_repeats']}번. "
        f"버전 Python {ver['python']}, numpy {ver['numpy']}, scikit-learn {ver['scikit-learn']}, scipy {ver['scipy']}, "
        f"matplotlib {ver['matplotlib']}, 글꼴 {ver['font']}",
        "- **분할은 운영 게이트와 같다**(ARCHITECTURE 5-1, `rules.split_of`): 학습 1995~2015, 검증 2016~2019, "
        "고정 시험 2020~2025. 고정 시험 구간은 어느 모델의 학습에도 넣지 않는다",
        "- 모델 이름: **옛 모델** = 1995~2015로 한 번 학습하고 고정(`train.py`의 검증용 모델과 같은 행). "
        "**해마다 재학습** = 평가하는 해 Y 바로 앞까지로 다시 학습하되 고정 시험 구간은 뺀다 → 2021년 이후는 "
        "t < 2020 모델(`train.py`의 첫 모델과 같은 행)과 같다",
        "",
        "## 한 장 요약 (발표용 후보)",
        f"- 태양 활동은 약 11년 주기로 바뀌고, 그에 따라 **입력 분포가 해마다 움직인다**(PSI 0.25 넘는 해 {len(big)}개). [확인]",
        f"- 같은 모델이라도 **해마다 오차가 {old.min():.2f}~{old.max():.2f}로 출렁인다**. "
        f"옛 모델이 학습하지 않은 해({unseen_y[0]}~{unseen_y[-1]})만 봐도 오차와 그해 Kp 평균의 상관 {u_kp:.2f}: "
        "오차는 태양 활동과 상관이 있다. [확인]",
        f"- **다시 학습해도 오차는 거의 같다**(옛 모델과의 차이 {_pm(min(d_all))}~{_pm(max(d_all))}). "
        "[확인] 모델 나이(학습 뒤 지난 해 수)의 영향은 따로 비교하지 않았다. [미확인]",
        '- 그래서 MLOps가 필요한 이유는 "모델이 빨리 낡아서"가 아니라 **"세상이 해마다 바뀌어 매번 같은 잣대로 확인해야 해서"**다: '
        "새 해의 RMSE만 보면 태양 활동 때문에 좋아지거나 나빠진 것을 모델 탓으로 착각한다 → 고정 시험 구간·지속성 기준선과 "
        "비교하는 게이트, 나빠지면 막고 되돌리는 승격·롤백. [추론]",
        "",
        "---",
        "",
        "## 1. 결측: 연도별",
        "![연도별 결측](eda/1_missing_by_year.png)",
        "",
        "- 전체 결측: " + ", ".join(f"{lab[k]} {p}%" for k, p in num["missing_pct_total"].items()) + ". [확인]",
        "- 한 변수가 5% 넘게 빠진 해: " + (", ".join(f"{lab[k]} {Y}년 {p:.1f}%" for k, Y, p in heavy) or "없음")
        + f". 완전한 행이 가장 많이 빠진 해는 {num['incomplete_pct_by_year_max']['year']}년 "
        f"{num['incomplete_pct_by_year_max']['pct']}%. [확인]",
        "",
        "> **그래서 무엇을 정했나**: 지금 규칙(입력 5개와 정답이 모두 있는 행만, 채워 넣기 없음)을 유지한다. "
        f"폭풍 세트는 결측과 상관없이 먼저 고정하고 뺀 블록을 따로 적는다(시험 구간 폭풍 {ss['total']}개 중 "
        f"{ss['total'] - ss['evaluated']}개 제외) — 결측이 특정 해에 몰려 있기 때문. [추론]",
        "",
        "## 2. 분포와 폭풍 불균형",
        "![Kp 분포](eda/2_kp_distribution.png)",
        "",
        f"- Kp 중앙값 {num['kp_quantiles']['50']}, 90% {num['kp_quantiles']['90']}, 99% {num['kp_quantiles']['99']}. "
        f"**폭풍(Kp ≥ 5)은 전체 블록의 {num['storm_pct_all']:.1f}%**({num['storm_blocks_all']:,} / {num['rows']:,}). [확인]",
        f"- 첫 모델(t < 2020 학습)의 고정 시험 RMSE {fm['all']:.2f}, 폭풍 블록만 {fm['storm']:.2f}. "
        "전체 RMSE는 조용한 블록이 좌우한다. [확인]",
        "",
        "> **그래서 무엇을 정했나**: 전체 RMSE 게이트(G2)만으로는 폭풍을 못 보는 모델이 통과할 수 있으므로 "
        f"**G3(폭풍 RMSE)를 유지**한다. 폭풍 세트는 시험 구간 6년 전체(평가 {ss['evaluated']}개)로 잡는다. [추론]",
        "",
        "## 3. 상관관계 (입력 5개 + 정답 Kp)",
        "![상관](eda/3_correlation.png)",
        "",
        "- 정답 Kp와의 스피어만 상관: "
        + ", ".join(f"{lab[k]} {sp[k]:.2f}" for k in sorted(sp, key=lambda k: -abs(sp[k]))) + ". [확인]",
        "- 입력끼리 가장 얽힌 짝: " + ", ".join(f"{lab[a]}–{lab[b]} {r:.2f}" for a, b, r in pairs) + ". [확인]",
        "- 순위 상관(스피어만)을 쓴 이유: 밀도·속도 분포가 한쪽으로 길게 치우쳐 선형 상관이 큰 값 몇 개에 끌려간다. [추론]",
        "",
        "> **그래서 무엇을 정했나**: 입력 5개(계약 `rules.FEATURES`)를 그대로 쓴다. 상관이 높은 짝이 있어 중요도(8절)는 "
        '"하나를 빼도 다른 것이 대신한다"는 점을 감안해 읽는다. [추론]',
        "",
        "## 4. 시차 상관: 태양풍이 몇 시간 뒤 Kp에 반영되나",
        "![시차 상관](eda/4_lag_correlation.png)",
        "",
        "- OMNI 시간값을 L시간 앞으로 밀며 목표 블록 [t, t+3h) Kp와 스피어만 상관을 봤다(음수 L = 목표 블록 안). [확인]",
        f"- Bz: |상관|이 L = {bz_peak}시간에서 가장 크고({abs(lag['bz_gsm'][bz_peak]):.2f}), 1시간 "
        f"{abs(lag['bz_gsm'][1]):.2f} → 3시간 {abs(lag['bz_gsm'][3]):.2f} → 6시간 {abs(lag['bz_gsm'][6]):.2f}. "
        f"속도 {lag['v'][0]:.2f} → {lag['v'][12]:.2f}, Bt {lag['bt'][0]:.2f} → {lag['bt'][12]:.2f}(0 → 12시간). "
        f"밀도는 어느 시차에서도 {max(abs(r) for r in lag['n'].values()):.2f} 이하. [확인]",
        "- 가장 잘 맞는 시차가 목표 블록 안이면 **예보 때 아직 없는 태양풍이 가장 중요하다**는 뜻 → "
        "오차의 큰 몫은 문제 자체(3시간 앞 예보)에서 온다. [추론]",
        "",
        "> **그래서 무엇을 정했나**: 입력 창 [t−3h, t)(가장 최근 3시간)를 유지한다 — Bz 정보가 몇 시간 만에 줄어든다. [추론]",
        "",
        "## 5. 연도별 드리프트: 태양 활동 약 11년 주기",
        "![태양 주기](eda/5_drift_solar_cycle.png)",
        "",
        "- 폭풍 비율이 가장 높은 해: " + ", ".join(f"{Y}년 {py[Y]['storm_pct']:.1f}%" for Y in peaks)
        + " / 가장 낮은 해: " + ", ".join(f"{Y}년 {py[Y]['storm_pct']:.1f}%" for Y in lows)
        + ". Kp 평균과 태양풍 속도 중앙값도 같은 박자로 오르내린다(그림). [확인]",
        "- 고정 시험 구간 2020~2025는 극소에서 극대로 올라가는 반 주기를 담는다. 주기 시기는 흑점 자료(SILSO)로 확인하지 않음. [추론]",
        "",
        "> **그래서 무엇을 정했나**: 시험 구간을 2020~2025 **6년 전체**로 고정하는 지금 규칙(5-1)을 유지한다. "
        "1~2년만 쓰면 그해가 극소인지 극대인지에 따라 점수가 크게 달라진다(6절). [추론]",
        "",
        "## 6. 옛 모델을 최근 자료에 쓰면 오차가 어떻게 되나 — 핵심",
        "![연도별 오차](eda/6_drift_error.png)",
        "",
        f"- 옛 모델(1995~2015 학습, 고정)의 연도별 RMSE: 가장 낮은 {ys[int(old.argmin())]}년 {old.min():.3f}, "
        f"가장 높은 {ys[int(old.argmax())]}년 {old.max():.3f}. 고정 시험 구간 2020~2025 평균 "
        f"{np.mean([yr[Y]['old'] for Y in test_y]):.3f}, 학습에 쓴 해({train_y[0]}~{train_y[-1]}) 평균 "
        f"{np.mean([yr[Y]['old'] for Y in train_y]):.3f}. [확인]",
        f"- 옛 모델이 학습하지 않은 해({unseen_y[0]}~{unseen_y[-1]}, {len(unseen_y)}개)의 연도별 RMSE와 그해 Kp 평균의 상관 "
        f"{u_kp:.2f}, 폭풍 비율과 {u_storm:.2f}(학습에 쓴 해까지 합친 {len(ys)}개로는 {r_kp:.2f}·{r_storm:.2f}). "
        "**오차는 그해 태양 활동과 상관이 있다**. [확인]",
        "- 모델 나이(학습 뒤 지난 해 수)와 태양 활동 중 무엇이 오차를 더 좌우하는지는 비교하지 않았다 — "
        "나이를 따로 떼어 본 분석이 없다. [미확인]",
        f"- 해마다 재학습({re_y[0]}~{re_y[-1]}, 시험 구간 제외)과 옛 모델의 차이 {_pm(min(d_all))}~{_pm(max(d_all))}"
        + (f", 폭풍 블록 RMSE 차이 {_pm(min(d_st), 2)}~{_pm(max(d_st), 2)}" if d_st else "")
        + ". 2021년 이후는 시험 구간을 빼므로 학습 행이 늘지 않아 t < 2020 모델 하나와 같다. [확인]",
        f"- 지속성(직전 Kp 그대로)보다 모든 해에서 {min(gain):.2f}~{max(gain):.2f} 낮다. [확인]",
        "- 재학습 효과가 작은 이유: 입력 5개로 배우는 관계(태양풍 → Kp)는 해마다 크게 바뀌지 않고, 20년 넘는 자료에 "
        "몇 년을 더해도 모델이 거의 안 바뀐다. 16_backtest의 28일 단위 재학습과 같은 결론. [추론]",
        "",
        "> **그래서 무엇을 정했나**: 승격 판정은 **새 해의 점수가 아니라 고정 시험 구간에서 후보와 운영 모델을 나란히 비교**하는 "
        '지금 게이트(G2 +0.01, G3 +0.03)를 유지한다. 재학습은 "좋아지게"보다 "새 자료가 들어와도 나빠지지 않음을 매번 '
        '확인하고 기록"하는 일로 설명한다. [추론]',
        "",
        "## 7. 입력 분포 이동 (PSI)",
        "![분포 이동](eda/7_drift_shift.png)",
        "",
        f"- PSI = Σ(올해 − 기준)·ln(올해/기준), 기준 = 학습 구간 1995~2015의 {st['psi_bins']}분위 칸. "
        "0.1 미만 작음, 0.25 넘으면 큼. [확인]",
        "- 입력 하나라도 0.25 넘은 해: " + (", ".join(big_year(Y) for Y in big) or "없음")
        + f". Bz는 최대 {max(ps['bz_gsm'].values()):.2f}. [확인]",
        "- 6절과 같이 보면 분포 이동이 곧 성능 저하는 아니다. [추론]",
        "",
        "> **그래서 무엇을 정했나**: PSI는 **경보가 아니라 기록용**(재학습 실행 기록에 남길 후보). 막는 것은 6절의 게이트가 한다. [추론]",
        "",
        "## 8. 특성 중요도 (순열 중요도)",
        "![순열 중요도](eda/8_importance.png)",
        "",
        f"- 첫 모델(t < 2020 학습)을 고정 시험 구간에서 입력 하나씩 섞어 RMSE가 얼마나 늘었나({st['permutation_repeats']}번 평균). [확인]",
        f"- 전체({imp['all']['rows']:,}개): {imp_line('all')}. 폭풍 블록({imp['storm']['rows']}개): {imp_line('storm')}. [확인]",
        "- 상관이 높은 입력이 중요도는 낮을 수 있다: 같은 정보를 다른 입력에서 얻기 때문. [추론]",
        "",
        "> **그래서 무엇을 정했나**: 입력은 계약대로 5개를 유지한다. 학습은 결측 없는 행만 쓰므로 "
        "**속도·Bz가 빠진 입력의 예보 품질은 확인하지 않았다** → 아래 '정해야 할 것'.",
        "",
        "---",
        "",
        "## 확인 못 한 것",
        "- 흑점 수(SILSO)로 태양 주기를 직접 겹쳐 보지 않음(폭풍 비율로 대신함)",
        "- 결측이 특정 해에 몰린 원인",
        "- 속도·Bz가 결측인 입력에서 첫 모델의 오차(학습은 결측 없는 행만 씀)",
        "- 군집화·PCA(입력 5개라 효과 작음, 이슈에서 뺌)",
        "",
        "## 정해야 할 것",
        '- 발표 "MLOps가 필요한 이유" 한 장: 5절(태양 주기)과 6절(연도별 오차) 중 어느 것, 또는 둘을 위아래로',
        "- PSI를 재학습 실행 기록에 남길지(7절)",
        "- 속도나 Bz가 결측일 때 지금처럼 모델에 넣을지, `input_missing`으로 보낼지",
        "",
    ]
    return "\n".join(lines)


def write_outputs(outd: Path, num: dict) -> None:
    """<out>/eda/numbers.json과 <out>/eda.md를 쓴다. 보고서는 JSON으로 한 번 바꾼 숫자로 만든다(파일만으로 다시 만들 수 있게)."""
    text = json.dumps(num, indent=1, ensure_ascii=False) + "\n"
    (outd / "eda").mkdir(parents=True, exist_ok=True)
    (outd / "eda" / "numbers.json").write_text(text, encoding="utf-8", newline="\n")
    (outd / "eda.md").write_text(render_report(json.loads(text)), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3])
