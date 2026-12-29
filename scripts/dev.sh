#!/bin/bash
# Launches Firefox with a Prism profile: privacy prefs, liquid-glass chrome and the Prism extension loaded live.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec node "$ROOT/scripts/prism.js" --no-ollama "$@"
