# api 이미지 (이슈 #22, ARCH 3·6-2). 모델은 이미지에 넣지 않고 /models에 읽기 전용으로 붙인다(contracts-1A 8절).
# 빌드 맥락은 저장소 맨 위: docker build -f api/Dockerfile -t dalmeong-api .   (room/Dockerfile과 같은 모양)
FROM python:3.14.9-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.5 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never PYTHONUNBUFFERED=1
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev
COPY db ./db
COPY api ./api
RUN useradd --system --uid 10001 app
USER app
HEALTHCHECK --interval=30s --timeout=3s CMD ["/app/.venv/bin/python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)"]
EXPOSE 8000
CMD ["/app/.venv/bin/uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]
