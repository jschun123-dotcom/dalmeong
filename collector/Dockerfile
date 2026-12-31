# collector 이미지 (이슈 #22). 수집 5분·예보 발행(collector.loop). DB 마이그레이션(db.migrate)도 이 이미지로 돌린다(compose의 migrate).
# 빌드 맥락은 저장소 맨 위: docker build -f collector/Dockerfile -t dalmeong-collector .   (room/Dockerfile과 같은 모양)
FROM python:3.14.9-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.5 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never PYTHONUNBUFFERED=1
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev
COPY db ./db
COPY collector ./collector
RUN useradd --system --uid 10001 app \
 && mkdir -p /state /images \
 && chown app:app /state /images
# 새 named volume은 처음 붙을 때 이미지 안 폴더의 소유권을 그대로 받는다 → UID 10001(app)이 /state(검증자 상태)·
# /images(사진 캐시, caddy가 읽어 /images/로 제공)에 쓸 수 있다(Codex #94 지적). deploy/smoke.sh가 쓰기를 확인한다.
USER app

CMD ["/app/.venv/bin/python", "-m", "collector.loop"]
