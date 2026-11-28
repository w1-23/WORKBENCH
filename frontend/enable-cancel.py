# SPDX-License-Identifier: AGPL-3.0-only
"""Expose upstream NumberField cancel in TypographyControls for a remote writer."""
from pathlib import Path
import sys

root = Path(sys.argv[1]) / "src/components/inspector"
for file, changes in {
    "typographyAdapter.ts": [("  endGesture: () => void\n", "  endGesture: () => void\n  cancelGesture?: () => void\n")],
    "controls/TypographyControls.tsx": [("            onScrubEnd={adapter.endGesture}\n", "            onScrubEnd={adapter.endGesture}\n            onScrubCancel={adapter.cancelGesture}\n")],
    "controls/textRows.tsx": [
        ("  onScrubEnd,\n  labelWidth,", "  onScrubEnd,\n  onScrubCancel,\n  labelWidth,"),
        ("  onScrubEnd?: () => void\n  labelWidth?", "  onScrubEnd?: () => void\n  onScrubCancel?: () => void\n  labelWidth?"),
        ("        onScrubEnd={onScrubEnd}\n", "        onScrubEnd={onScrubEnd}\n        onScrubCancel={onScrubCancel}\n"),
    ],
}.items():
    path = root / file
    source = path.read_text()
    for original, modified in changes:
        if file == "controls/textRows.tsx":
            before, split, source = source.partition("export function FontSizeRow(")
            assert split
        assert source.count(original) == 1, (file, original)
        source = source.replace(original, modified)
        if file == "controls/textRows.tsx":
            source = before + split + source
    path.write_text(source)
