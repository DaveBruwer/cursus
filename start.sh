#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${1:-8080}"

if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 is required to run the zero-install local server."
  exit 1
fi

while python3 -c "import socket, sys; s = socket.socket(); s.settimeout(0.2); sys.exit(0 if s.connect_ex(('127.0.0.1', int(sys.argv[1]))) == 0 else 1)" "$PORT" 2>/dev/null; do
  PORT=$((PORT + 1))
done

echo "Starting Cursus offline server at http://127.0.0.1:${PORT}"
echo "Open in Chrome or Edge for automatic JSON file saving."
echo "Press Ctrl+C to stop."

cd "$DIR"
exec python3 -m http.server "$PORT" --bind 127.0.0.1
