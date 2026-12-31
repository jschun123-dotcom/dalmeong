# room 이미지 (이슈 #14, ARCHITECTURE 3·6-2). 빌드 맥락은 저장소 맨 위(uv.lock을 쓰려고):
#   docker build -f room/Dockerfile -t dalmeong-room .
# 의존성은 uv.lock 그대로(--locked), 서빙용 기본 의존성만(테스트·학습 묶음 제외).
FROM python:3.14.9-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.5 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never PYTHONUNBUFFERED=1
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev
COPY room ./room
COPY web/music/catalog.json ./web/music/catalog.json
RUN useradd --system --uid 10001 room
USER room
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD ["/app/.venv/bin/python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)"]
CMD ["/app/.venv/bin/uvicorn", "room.main:app", "--host", "0.0.0.0", "--port", "8000"]
