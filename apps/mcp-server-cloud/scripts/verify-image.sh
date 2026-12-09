#!/usr/bin/env bash
# AC-5: build the production image and prove it serves the bundled catalog offline.
#
#   bash scripts/verify-image.sh [image-tag]
#
# 1. Bundles the catalog from this checkout into data/ (the Docker build context).
# 2. Builds the image. The build fails by itself when the catalog is incomplete.
# 3. Runs the catalog check in a container with networking disabled.
# 4. Compares the bundled copy of the probe skill inside the image with the
#    source file in this checkout, byte for byte.
#
# Needs Docker. Deploys nothing and pushes nothing.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$APP_DIR/../.." && pwd)"
IMAGE="${1:-commander-mcp:verify}"

cd "$APP_DIR"
node scripts/bundle-catalog.mjs
docker build --quiet --tag "$IMAGE" . >/dev/null
echo "✓ Image built: $IMAGE"

docker run --rm --network none "$IMAGE" node scripts/check-image-catalog.mjs

probe="$(node -e 'console.log(require("./data/catalog-manifest.json").probe.path)')"
if ! docker run --rm --network none "$IMAGE" cat "data/$probe" | cmp -s - "$REPO_ROOT/$probe"; then
  echo "✗ data/$probe in the image differs from $probe in this checkout" >&2
  exit 1
fi
echo "✓ $probe in the image is byte-identical to the source in this checkout"
