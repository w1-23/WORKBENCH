# SPDX-License-Identifier: AGPL-3.0-only
"""Verify the upstream browser source and its build inputs before copying them."""
import hashlib
import sys
from pathlib import Path

# Tavotto dbaa3fb1857ea8c956fdb48f8916244c53155d3d, upstream archive.
EXPECTED = "dbc330425b94fdba8443d50a486f36b4572cd97a466d114d1a114535ca289dce"
INPUTS = (
    "web/src", "web/scripts", "web/pnpm-lock.yaml", "web/package.json",
    "web/vite.config.ts", "web/tsconfig.app.json", "src/tavotto/profiles",
    "src/tavotto/pdfbackend/canvas_coverage.json", "packaging/playground-runtime.json",
)

root = Path(sys.argv[1])
files = set()
for name in INPUTS:
    path = root / name
    if path.is_dir():
        files.update(p for p in path.rglob("*") if p.is_file())
    else:
        files.add(path)
hash_tree = hashlib.sha256()
for path in sorted(files):
    if path.is_symlink():
        raise SystemExit(f"Unexpected symlink in pinned frontend: {path.relative_to(root)}")
    hash_tree.update(path.relative_to(root).as_posix().encode() + b"\0" + hashlib.sha256(path.read_bytes()).digest())
if hash_tree.hexdigest() != EXPECTED:
    raise SystemExit("Upstream frontend files do not match the pinned Tavotto archive")
print(f"Verified browser build source ({len(files)} files)")
