# SPDX-License-Identifier: AGPL-3.0-only
"""Connect staged upstream tree and group controls to a remote Workbench document."""
from pathlib import Path
import sys

root = Path(sys.argv[1]) / 'src/components'

def adapt(file, changes):
    path = root / file
    text = path.read_text()
    for before, after in changes:
        assert text.count(before) == 1, (file, before)
        text = text.replace(before, after)
    path.write_text(text)

adapt('left/ElementTree.tsx', [
    ('import { memo,', 'import { createContext, useContext, memo,'),
    ('function TreeView({', '''export const RemoteElementTree = createContext<{
  selected: string[]
  select: (gid: string | null, additive: boolean) => void
  lock?: (gid: string) => void
  visibility?: (gid: string, visible: boolean) => void
} | null>(null)

export function TreeView({'''),
    ("  useTranslation('workspace')\n  const selectedGids = useUiStore((s) => s.selectedGids)", "  useTranslation('workspace')\n  const remote = useContext(RemoteElementTree)\n  const localSelection = useUiStore((s) => s.selectedGids)\n  const selectedGids = remote?.selected ?? localSelection"),
    ('      const ui = useUiStore.getState()\n      const select = () => {', '      if (remote) { remote.select(gid, additive); return }\n      const ui = useUiStore.getState()\n      const select = () => {'),
    ('    [panelId],', '    [panelId, remote],'),
    ("  const unsupported = unsupportedOf(role)", "  const remote = useContext(RemoteElementTree)\n  const unsupported = unsupportedOf(role)"),
    ('if (canHide && !hidden) hideElement(panelId, gid, label)', 'if (canHide && !hidden) { if (remote) remote.visibility?.(gid, false); else hideElement(panelId, gid, label) }'),
    ('          useUiStore.getState().setSelectedGid(null)', '          if (remote) remote.select(null, false); else useUiStore.getState().setSelectedGid(null)'),
    ('<RowMenu state={menu} label={et(\'rowActions\', { label: shown })}', '<RowMenu state={menu} modal={remote ? false : undefined} label={et(\'rowActions\', { label: shown })}'),
    ('          {lockable && (', '          {lockable && (!remote || remote.lock) && ('),
    ('onSelect={() => toggleElementLocked(panelId, gid, label)}', 'onSelect={() => remote ? remote.lock?.(gid) : toggleElementLocked(panelId, gid, label)}'),
    ('          {canHide && (', '          {canHide && (!remote || remote.visibility) && ('),
    ('onSelect={() => (hidden ? unhideElement(panelId, gid) : hideElement(panelId, gid, label))}', 'onSelect={() => remote ? remote.visibility?.(gid, hidden) : (hidden ? unhideElement(panelId, gid) : hideElement(panelId, gid, label))}'),
])
adapt('inspector/GroupPage.tsx', [
    ("import { useTranslation }", "import type { PanelOverride } from '@/types/document'\nimport { useTranslation }"),
    ('  group,\n}: {', '  group,\n  remote,\n}: {'),
    ('  group: ManifestGroup\n})', '  group: ManifestGroup\n  remote?: { writable: boolean; select: (gid: string) => void; commit: (patches: PanelOverride[]) => void }\n})'),
    ('  const exactManifest = useExactPanelManifest(panel)', '  const localManifest = useExactPanelManifest(panel)\n  const exactManifest = remote ? (remote.writable ? manifest : null) : localManifest'),
    ('  const select = (gid: string) => useUiStore.getState().setSelectedGid(gid)', '  const select = remote?.select ?? ((gid: string) => useUiStore.getState().setSelectedGid(gid))'),
    ('<ScaleField panel={panel} group={layout} />', '<ScaleField panel={panel} group={layout} onCommit={remote?.commit} />'),
])
# Embedded row menus must not inject Radix's modal scroll-lock stylesheet.
# Keep the existing keyboard/menu component and the shell's strict CSP.
adapt('ui/RowMenu.tsx', [
    ('  onCloseAutoFocus,\n  ...rest', '  onCloseAutoFocus,\n  modal,\n  ...rest'),
    ('  onCloseAutoFocus?: (e: Event) => void', '  onCloseAutoFocus?: (e: Event) => void\n  modal?: boolean'),
    ('        open={mode === \'button\'}', '        modal={modal}\n        open={mode === \'button\'}'),
])
adapt('inspector/ElementInspector.tsx', [
    ('export function ScaleField({ panel, group, meta }: { panel: PanelObject; group: Group; meta?: ReactNode }) {', "export function ScaleField({ panel, group, meta, onCommit }: { panel: PanelObject; group: Group; meta?: ReactNode; onCommit?: (patches: ReturnType<typeof groupPatches>) => void }) {"),
    ('''    setOverrides(
      panel.id,
      group.entries.length === 1
        ? elMsg('scaleAxes')
        : elMsg('scaleAxesMulti', { count: group.entries.length }),
      groupPatches(group, scaleGroupAbout(group.box, pct / 100)),
    )''','''    const patches = groupPatches(group, scaleGroupAbout(group.box, pct / 100))
    if (onCommit) onCommit(patches)
    else setOverrides(
      panel.id,
      group.entries.length === 1
        ? elMsg('scaleAxes')
        : elMsg('scaleAxesMulti', { count: group.entries.length }),
      patches,
    )'''),
])

# Keep the upstream groupMove math and companion/carry rules. Swap only the
# preview surface and the persistence callback for the embedded Workbench.
adapt('../canvas/interactions.ts', [
    ("import { setOverride, setOverrides } from '@/store/actions'", "import { setOverride, setOverrides } from '@/store/actions'\nimport type { PanelOverride } from '@/types/document'"),
    ('const carriesContents = ', 'export const carriesContents = '),
    ('function contentAxisLock(', 'export function contentAxisLock('),
    ('export function groupMove(panel: PanelObject, entries: AlignEntry[]): InFigureMove {',
     'export function groupMove(panel: PanelObject, entries: AlignEntry[], remote?: { manifest: Manifest; commit: (patches: PanelOverride[]) => void }): InFigureMove {'),
    ('  // 纯平移的乐观预览是准的（不像缩放会触发 matplotlib 重排），SVG 一起跟手\n  beginElementPreview(panel)',
     '  // 纯平移的乐观预览是准的（不像缩放会触发 matplotlib 重排），SVG 一起跟手\n  if (!remote) beginElementPreview(panel)'),
    ('  const manifest = exactPanelManifest(useRenderStore.getState(), panel)\n  const carried = manifest\n    ? patchContents(',
     '  const manifest = remote?.manifest ?? exactPanelManifest(useRenderStore.getState(), panel)\n  const carried = manifest\n    ? patchContents('),
    ("      if (entries.every((en, i) => sameAfterRound4(boxes[i], en.box))) {\n        cancelElementPreview()", "      if (entries.every((en, i) => sameAfterRound4(boxes[i], en.box))) {\n        if (!remote) cancelElementPreview()"),
    ("      setOverrides(panel.id, hist('moveElements', { count: entries.length }), [", "      const changes = ["),
    ("        ...(carry ? carried.map((c) => c.shift(dfx, dfy)) : []),\n      ])\n      commitElementPreview(panel.id)\n      return true\n    },\n    cancel: () => cancelElementPreview(),",
     "        ...(carry ? carried.map((c) => c.shift(dfx, dfy)) : []),\n      ]\n      if (remote) remote.commit(changes)\n      else {\n        setOverrides(panel.id, hist('moveElements', { count: entries.length }), changes)\n        commitElementPreview(panel.id)\n      }\n      return true\n    },\n    cancel: () => { if (!remote) cancelElementPreview() },"),
])
