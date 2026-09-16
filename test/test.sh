#!/usr/bin/env bash

set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <path> [secret]"
  echo "  $0 111111111111111111/webhook-token   # legacy path"
  echo "  $0 mizule my-github-secret            # named target, signed"
  echo "  $0 mizule/releases my-github-secret   # named route, signed"
  exit 1
fi

TARGET_PATH="${1#/}"
SECRET="${2-}"

# Script directory, so it works no matter where you call it from
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

HEADERS_FILE="$SCRIPT_DIR/headers.http"
BODY_FILE="$SCRIPT_DIR/body.json"
BASE_URL="${BASE_URL:-http://localhost:8787}"

# Basic sanity‑checks
[[ -f "$HEADERS_FILE" ]] || { echo "Missing $HEADERS_FILE"; exit 1; }
[[ -f "$BODY_FILE"    ]] || { echo "Missing $BODY_FILE"; exit 1; }

echo "POST ${BASE_URL}/${TARGET_PATH}"

SIGNATURE_ARGS=()
if [[ -n "$SECRET" ]]; then
  # Named targets require a valid X-Hub-Signature-256 over the raw body.
  DIGEST="$(openssl dgst -sha256 -hmac "$SECRET" -hex < "$BODY_FILE" | awk '{print $NF}')"
  SIGNATURE_ARGS=(-H "X-Hub-Signature-256: sha256=${DIGEST}")
  echo "Signed with sha256=${DIGEST}"
else
  echo "No secret given; sending unsigned (legacy paths only)"
fi

curl -vv --show-error --fail \
     -X POST \
     -H @"$HEADERS_FILE" \
     "${SIGNATURE_ARGS[@]}" \
     --data-binary @"$BODY_FILE" \
     "${BASE_URL}/${TARGET_PATH}"
