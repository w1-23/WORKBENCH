# SPDX-License-Identifier: AGPL-3.0-only
"""Expose the pinned inspector's related-object navigation to the Workbench bridge."""
from pathlib import Path
import sys

root = Path(sys.argv[1]) / 'src'
path = root / 'components/inspector/ElementInspector.tsx'
source = path.read_text()
for before, after in [
    ('function relatedGids(', 'export function relatedGids('),
    (
        'function RelatedRow({ manifest, element }: { manifest: Manifest; element: ManifestElement }) {',
        'export function RelatedRow({ manifest, element, onSelect }: '
        '{ manifest: Manifest; element: ManifestElement; onSelect?: (gid: string) => void }) {',
    ),
    (
        'onClick={() => useUiStore.getState().setSelectedGid(it.gid)}',
        'data-related-target={it.gid}\n          onClick={() => (onSelect ?? ((gid: string) => useUiStore.getState().setSelectedGid(gid)))(it.gid)}',
    ),
]:
    assert source.count(before) == 1, before
    source = source.replace(before, after)
path.write_text(source)
