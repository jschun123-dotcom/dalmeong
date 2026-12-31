#!/bin/bash
# Lightsail 시작 스크립트 (Amazon Linux 2023, x86_64). 생성 시 root로 1회 실행. 다시 실행해도 안전하게 작성.
set -euxo pipefail

# 1) Docker + 러너 의존성(git·libicu·shasum)
dnf install -y docker git libicu perl-Digest-SHA
systemctl enable --now docker
usermod -aG docker ec2-user

# 2) Compose 플러그인: 버전 고정 + SHA-256 확인 후 설치
COMPOSE_VER=v2.29.7
COMPOSE_SHA=383ce6698cd5d5bbf958d2c8489ed75094e34a77d340404d9f32c4ae9e12baf0
mkdir -p /usr/local/lib/docker/cli-plugins
curl -fsSL "https://github.com/docker/compose/releases/download/${COMPOSE_VER}/docker-compose-linux-x86_64" \
  -o /tmp/docker-compose
echo "${COMPOSE_SHA}  /tmp/docker-compose" | sha256sum -c -
install -m 0755 /tmp/docker-compose /usr/local/lib/docker/cli-plugins/docker-compose
rm -f /tmp/docker-compose

# 3) 서비스 폴더: 만드는 폴더만 소유권 변경(재귀 X — 나중에 생길 DB 데이터 소유권을 건드리지 않게)
mkdir -p /srv/dalmeong/releases /srv/dalmeong/models
chown ec2-user:ec2-user /srv/dalmeong /srv/dalmeong/releases /srv/dalmeong/models

# 4) 스왑 2GB: 이미 켜져 있으면 건너뜀, fstab 중복 방지
if ! swapon --show=NAME --noheadings | grep -Fxq /swapfile; then
  if [ ! -e /swapfile ]; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile
  fi
  swapon /swapfile
fi
grep -Eq '^[[:space:]]*/swapfile[[:space:]]' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
