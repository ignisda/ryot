#!/usr/bin/env bash
set -euo pipefail

# Compiles the executables. Those the server runs go to ../dist, which releases ship whole; the
# snapshot generator stays out of it.
cd "$(dirname "$0")"
cargo build --release --bins

# macOS caches executable signatures by inode, so a published executable is replaced, never overwritten.
publish() {
	mkdir -p "$2"
	cp "${CARGO_TARGET_DIR:-target}/release/$1" "$2/$1.tmp"
	mv -f "$2/$1.tmp" "$2/$1"
}
publish ryot-sandboxd ../dist
publish ryot-sandbox-launcher ../dist
publish ryot-sandbox-snapshots dist
