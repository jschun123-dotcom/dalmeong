#!/usr/bin/env bash
# 부하 시험(#34) 뒤 서버 자원 읽기 — 읽기만 한다(컨테이너·파일을 바꾸지 않음). load-test.yml의 server job(self-hosted)이 부른다.
# 사용: deploy/load_server_stats.sh <시작 epoch 초> <끝 epoch 초> <내보낼 폴더>
# - Prometheus(내부 전용, 30초마다 긁음)에서 시험 동안의 서버 메모리 여유·CPU·room 접속 수를 구간으로 읽는다
#   → 시험 중에 러너를 잡고 있지 않아도 되어, "배포 중 부하" 때 배포 job이 러너를 기다리지 않는다.
# - docker stats는 시험이 끝난 뒤 한 번(컨테이너별 메모리·한도). 구간 최댓값이 아님.
set -euo pipefail
start="${1:?시작 epoch}" end="${2:?끝 epoch}" out="${3:?내보낼 폴더}"
[[ "$start" =~ ^[0-9]+$ && "$end" =~ ^[0-9]+$ && "$start" -lt "$end" ]] || { echo "시각은 epoch 초, 시작 < 끝: $start $end"; exit 1; }
mkdir -p "$out"
out="$(cd "$out" && pwd)"
cd "${SRV:-/srv/dalmeong}"

docker stats --no-stream --format '{{json .}}' > "$out/docker_stats.jsonl"

prom() {  # $1 = 파일 이름, $2 = PromQL
  local q
  q="$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$2")"
  docker compose exec -T prometheus wget -qO- \
    "http://localhost:9090/api/v1/query_range?start=$start&end=$end&step=15&query=$q" > "$out/prom_$1.json" \
    || echo "Prometheus 읽기 실패: $1" >&2
}
prom mem_avail 'node_memory_MemAvailable_bytes'
prom mem_total 'node_memory_MemTotal_bytes'
prom cpu_busy '100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[1m])))'
prom room_clients 'dalmeong_room_clients'
ls -l "$out"
