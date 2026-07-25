#!/usr/bin/env bash

set -Eeuo pipefail

APP_NAME="${APP_NAME:-douyin-music-helper}"
DEPLOY_SHA="${DEPLOY_SHA:?DEPLOY_SHA is required}"
DEPLOY_DOMAIN="${DEPLOY_DOMAIN:-douyin.sxlx.tech}"
DEPLOY_AI_SMOKE="${DEPLOY_AI_SMOKE:-0}"
AI_RERANK_MODEL="${AI_RERANK_MODEL:-qwen3-vl-flash}"
ARCHIVE_PATH="${ARCHIVE_PATH:?ARCHIVE_PATH is required}"
CHECKSUM_PATH="${CHECKSUM_PATH:?CHECKSUM_PATH is required}"

APP_PORT="${APP_PORT:-3000}"
CANDIDATE_PORT="${CANDIDATE_PORT:-3001}"
RELEASES_ROOT="${RELEASES_ROOT:-/opt/douyin-music-helper-releases}"
DATA_ROOT="${DATA_ROOT:-/opt/douyin-music-helper-data}"
MEDIA_DIR="${MEDIA_DIR:-$DATA_ROOT/media}"
ENV_FILE="${ENV_FILE:-/opt/douyin-music-helper-config/.env.local}"
CURRENT_LINK="${CURRENT_LINK:-/opt/douyin-music-helper-current}"
INDEX_CURRENT_LINK="${INDEX_CURRENT_LINK:-/opt/douyin-music-helper-index-current}"
LOCK_FILE="${LOCK_FILE:-/var/lock/douyin-music-helper-deploy.lock}"
NPM_REGISTRY="${NPM_REGISTRY:-https://registry.npmmirror.com}"

if [[ ! "$DEPLOY_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "DEPLOY_SHA must be a full 40-character Git commit SHA" >&2
  exit 2
fi

for command_name in docker curl sha256sum tar flock; do
  command -v "$command_name" >/dev/null || {
    echo "Missing required command: $command_name" >&2
    exit 2
  }
done

[[ -f "$ARCHIVE_PATH" ]] || {
  echo "Missing source archive: $ARCHIVE_PATH" >&2
  exit 2
}
[[ -f "$CHECKSUM_PATH" ]] || {
  echo "Missing archive checksum: $CHECKSUM_PATH" >&2
  exit 2
}
[[ -f "$ENV_FILE" ]] || {
  echo "Missing server environment file: $ENV_FILE" >&2
  exit 2
}
[[ -s "$MEDIA_DIR/catalog/catalog.json" ]] || {
  echo "Missing persistent media catalog: $MEDIA_DIR/catalog/catalog.json" >&2
  exit 2
}

exec 9>"$LOCK_FILE"
flock -n 9 || {
  echo "Another deployment is already running" >&2
  exit 3
}

short_sha="${DEPLOY_SHA:0:12}"
image_tag="$APP_NAME:$short_sha"
release_dir="$RELEASES_ROOT/$DEPLOY_SHA"
staging_dir="$RELEASES_ROOT/.staging-$DEPLOY_SHA"
index_dir="$DATA_ROOT/indexes/$DEPLOY_SHA"
candidate_name="$APP_NAME-candidate-$short_sha"
rollback_name=""
switched=0

cleanup_candidate() {
  docker rm -f "$candidate_name" >/dev/null 2>&1 || true
  if [[ "$switched" -eq 0 && -n "$rollback_name" ]]; then
    docker rm -f "$APP_NAME" >/dev/null 2>&1 || true
    docker rename "$rollback_name" "$APP_NAME" >/dev/null 2>&1 || true
    docker start "$APP_NAME" >/dev/null 2>&1 || true
  fi
}
trap cleanup_candidate EXIT

echo "::group::Verify and extract source"
(
  cd "$(dirname "$ARCHIVE_PATH")"
  sha256sum --check "$(basename "$CHECKSUM_PATH")"
)

install -d -m 755 "$RELEASES_ROOT" "$DATA_ROOT/indexes"
if [[ ! -d "$release_dir" ]]; then
  find "$staging_dir" -depth -delete 2>/dev/null || true
  install -d -m 755 "$staging_dir"
  tar --extract --gzip --file "$ARCHIVE_PATH" --directory "$staging_dir" --no-same-owner
  find "$staging_dir" -name '._*' -type f -delete
  printf '%s\n' "$DEPLOY_SHA" >"$staging_dir/.deploy-sha"
  mv "$staging_dir" "$release_dir"
fi
[[ "$(cat "$release_dir/.deploy-sha")" == "$DEPLOY_SHA" ]] || {
  echo "Release directory SHA marker does not match" >&2
  exit 4
}
echo "::endgroup::"

echo "::group::Build immutable image"
existing_revision="$(
  docker image inspect "$image_tag" \
    --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' \
    2>/dev/null || true
)"
if [[ "$existing_revision" != "$DEPLOY_SHA" ]]; then
  docker build \
    --build-arg "NPM_REGISTRY=$NPM_REGISTRY" \
    --label "org.opencontainers.image.revision=$DEPLOY_SHA" \
    --tag "$image_tag" \
    "$release_dir"
fi
echo "::endgroup::"

echo "::group::Prepare isolated AI index"
install -d -m 755 "$index_dir"
if [[ ! -s "$index_dir/index.json" ]]; then
  active_index_source="$(
    docker inspect "$APP_NAME" \
      --format '{{ range .Mounts }}{{ if eq .Destination "/app/data/ai-index" }}{{ .Source }}{{ end }}{{ end }}' \
      2>/dev/null || true
  )"
  if [[ -s "$active_index_source/index.json" ]]; then
    cp "$active_index_source/index.json" "$index_dir/index.json"
  elif [[ -s "$DATA_ROOT/ai-index/index.json" ]]; then
    cp "$DATA_ROOT/ai-index/index.json" "$index_dir/index.json"
  fi
fi

docker run --rm \
  --user 0:0 \
  --env-file "$ENV_FILE" \
  --env "AI_RERANK_MODEL=$AI_RERANK_MODEL" \
  --volume "$MEDIA_DIR:/app/public/media:ro" \
  --volume "$index_dir:/app/data/ai-index" \
  "$image_tag" npm run ai:index

find "$index_dir" -type d -exec chmod 755 {} +
find "$index_dir" -type f -exec chmod 644 {} +

docker run --rm \
  --env-file "$ENV_FILE" \
  --env "AI_RERANK_MODEL=$AI_RERANK_MODEL" \
  --volume "$MEDIA_DIR:/app/public/media:ro" \
  --volume "$index_dir:/app/data/ai-index:ro" \
  "$image_tag" npm run ai:index:check

if [[ "$DEPLOY_AI_SMOKE" == "1" ]]; then
  docker run --rm \
    --env-file "$ENV_FILE" \
    --env "AI_RERANK_MODEL=$AI_RERANK_MODEL" \
    --volume "$MEDIA_DIR:/app/public/media:ro" \
    --volume "$index_dir:/app/data/ai-index:ro" \
    "$image_tag" npm run ai:smoke
fi
echo "::endgroup::"

echo "::group::Validate candidate"
docker rm -f "$candidate_name" >/dev/null 2>&1 || true
docker run --detach \
  --name "$candidate_name" \
  --env-file "$ENV_FILE" \
  --env "AI_RERANK_MODEL=$AI_RERANK_MODEL" \
  --volume "$MEDIA_DIR:/app/public/media:ro" \
  --volume "$index_dir:/app/data/ai-index:ro" \
  --publish "127.0.0.1:$CANDIDATE_PORT:3000" \
  "$image_tag" >/dev/null

for _ in {1..60}; do
  if curl --fail --silent --show-error "http://127.0.0.1:$CANDIDATE_PORT/" >/dev/null; then
    break
  fi
  sleep 1
done

curl --fail --silent --show-error "http://127.0.0.1:$CANDIDATE_PORT/" >/dev/null
curl --fail --silent --show-error \
  "http://127.0.0.1:$CANDIDATE_PORT/media/catalog/catalog.json" >/dev/null

api_status="$(
  curl --silent --show-error --output /dev/null --write-out '%{http_code}' \
    --header 'content-type: application/json' \
    --data '{}' \
    "http://127.0.0.1:$CANDIDATE_PORT/api/recommendations"
)"
[[ "$api_status" == "400" ]] || {
  echo "Candidate API validation returned HTTP $api_status" >&2
  exit 5
}
echo "::endgroup::"

echo "::group::Atomic cutover"
docker rm -f "$candidate_name" >/dev/null

if docker inspect "$APP_NAME" >/dev/null 2>&1; then
  old_revision="$(
    docker inspect "$APP_NAME" \
      --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' \
      2>/dev/null || true
  )"
  old_revision="${old_revision:0:12}"
  old_revision="${old_revision:-unknown}"
  rollback_name="$APP_NAME-rollback-$(date -u +%Y%m%dT%H%M%SZ)-$old_revision"
  docker stop "$APP_NAME" >/dev/null
  docker rename "$APP_NAME" "$rollback_name"
fi

docker run --detach \
  --restart unless-stopped \
  --name "$APP_NAME" \
  --env-file "$ENV_FILE" \
  --env "AI_RERANK_MODEL=$AI_RERANK_MODEL" \
  --volume "$MEDIA_DIR:/app/public/media:ro" \
  --volume "$index_dir:/app/data/ai-index:ro" \
  --publish "127.0.0.1:$APP_PORT:3000" \
  "$image_tag" >/dev/null

for _ in {1..60}; do
  if curl --fail --silent --show-error "http://127.0.0.1:$APP_PORT/" >/dev/null; then
    break
  fi
  sleep 1
done

curl --fail --silent --show-error "http://127.0.0.1:$APP_PORT/" >/dev/null
if [[ -n "$DEPLOY_DOMAIN" ]]; then
  curl --fail --silent --show-error \
    --resolve "$DEPLOY_DOMAIN:443:127.0.0.1" \
    "https://$DEPLOY_DOMAIN/" >/dev/null
fi

ln -sfn "$release_dir" "$CURRENT_LINK"
ln -sfn "$index_dir" "$INDEX_CURRENT_LINK"
switched=1
echo "::endgroup::"

echo "::group::Retention"
mapfile -t old_rollbacks < <(
  docker ps --all \
    --filter "name=^/${APP_NAME}-rollback-" \
    --format '{{.Names}}' |
    sort --reverse |
    tail --lines=+4
)
for old_rollback in "${old_rollbacks[@]}"; do
  docker rm "$old_rollback" >/dev/null
done

mapfile -t old_releases < <(
  find "$RELEASES_ROOT" \
    -mindepth 1 -maxdepth 1 -type d \
    ! -name '.staging-*' \
    -printf '%T@ %p\n' |
    sort --numeric-sort --reverse |
    tail --lines=+6 |
    cut --delimiter=' ' --fields=2-
)
for old_release in "${old_releases[@]}"; do
  [[ "$old_release" == "$release_dir" ]] && continue
  find "$old_release" -depth -delete
done

incoming_dir="$(dirname "$ARCHIVE_PATH")"
if [[ "$incoming_dir" == "/tmp/douyin-deploy-$DEPLOY_SHA" ]]; then
  find "$incoming_dir" -depth -delete
fi
echo "::endgroup::"

trap - EXIT
echo "Deployment complete: $DEPLOY_SHA"
