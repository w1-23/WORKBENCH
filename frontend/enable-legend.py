# SPDX-License-Identifier: AGPL-3.0-only
"""Expose the pinned legend presentation with a host writer and selection callback."""
from pathlib import Path
import sys

root = Path(sys.argv[1]) / 'src/components/inspector'
for name, changes in {
    'LegendCard.tsx': [
        ('import { useEffect,', 'import { createContext, useContext, useEffect,'),
        ('import type { PanelObject }', 'import type { PanelObject, PanelOverride }'),
        ('FIGURE_TEXT_BATCH_PROPS, useFigureTypography', 'FIGURE_TEXT_BATCH_PROPS, useFigureTypography, type TypographyAdapter'),
        ('  const hasTypography =', '''  return <LegendCardView panel={panel} legend={legend} views={views} typography={typography} labelWidth={labelWidth} />
}

export const RemoteLegend = createContext<{
  select: (gid: string) => void
  commit: (patches: PanelOverride[], remove: Pick<PanelOverride, 'gid' | 'prop'>[]) => void
} | null>(null)

export function LegendCardView({ panel, legend, views, typography, labelWidth = INSPECTOR_LABEL_W }: {
  panel: PanelObject
  legend: ManifestElement
  views: LegendEntryView[]
  typography: TypographyAdapter
  labelWidth?: RowLabelWidth
}) {
  useTranslation('inspector')
  const remote = useContext(RemoteLegend)
  const hasTypography ='''),
        ("    setOverride(panel.id, legend.gid, 'entry_order', next, true)", "    if (remote) remote.commit([{gid:legend.gid,prop:'entry_order',value:next}], [])\n    else setOverride(panel.id, legend.gid, 'entry_order', next, true)"),
        ('    if (v.hidden) unhideElement(panel.id, v.element.gid)', '''    if (remote) {
      const target = {gid:v.element.gid,prop:'visible'}
      if (v.hidden) remote.commit([], [target])
      else remote.commit([{...target,value:false}], [])
    } else if (v.hidden) unhideElement(panel.id, v.element.gid)'''),
        ('  const menu = useRowMenu()', '  const remote = useContext(RemoteLegend)\n  const menu = useRowMenu()'),
        ('onClick={() => useUiStore.getState().setSelectedGid(v.element.gid)}', 'onClick={() => remote ? remote.select(v.element.gid) : useUiStore.getState().setSelectedGid(v.element.gid)}'),
        ('        state={menu}\n', '        state={menu}\n        modal={remote ? false : undefined}\n'),
        ('style={{ color }}', 'color={color}'),
    ],
    'ElementInspector.tsx': [
        ('function containerLabelOf(', 'export function containerLabelOf('),
    ],
    'controls/LegendSpacingCard.tsx': [
        ("import { useElementWriter }", "import { useElementWriter, type ElementWriter }"),
        ('  const w = useElementWriter(panel, element)', '''  const writer = useElementWriter(panel, element)
  return <LegendSpacingView panel={panel} element={element} writer={writer} reset={prop => clearOverride(panel.id, element.gid, prop)} />
}

export function LegendSpacingView({panel, element, writer: w, reset}: {
  panel: PanelObject
  element: ManifestElement
  writer: Pick<ElementWriter, 'has' | 'read' | 'fieldOf' | 'write' | 'beginGesture' | 'endGesture'> & { cancelGesture?: () => void }
  reset: (prop: string) => void
}) {'''),
        ('onReset={() => clearOverride(panel.id, element.gid, prop)}', 'onReset={() => reset(prop)}'),
        ('                  onScrubEnd={w.endGesture}', '                  onScrubEnd={w.endGesture}\n                  onScrubCancel={w.cancelGesture}'),
    ],
    'controls/LegendBindingControl.tsx': [
        ('  onSetCustom,\n', '  onSetCustom,\n  onFollow,\n  onSelectSource,\n'),
        ('  onSetCustom: () => void\n', '  onSetCustom: () => void\n  onFollow?: () => void\n  onSelectSource?: (gid: string) => void\n'),
        ('linked ? onSetCustom() : restoreLegendEntryFollow(panel.id, element)', 'linked ? onSetCustom() : onFollow ? onFollow() : restoreLegendEntryFollow(panel.id, element)'),
        ('onClick={() => useUiStore.getState().setSelectedGid(source.gid)}', 'onClick={() => onSelectSource ? onSelectSource(source.gid) : useUiStore.getState().setSelectedGid(source.gid)}'),
    ],
    'legendTypography.ts': [
        ("  legend: ElementWriter,", "  legend: Pick<ElementWriter, 'fieldOf' | 'read' | 'write' | 'writeOnce' | 'beginGesture' | 'endGesture'> & { cancelGesture?: () => void },"),
        ('    beginGesture: () => legend.beginGesture(),', '    beginGesture: () => legend.beginGesture(),\n    cancelGesture: legend.cancelGesture ?? entries.cancelGesture,'),
    ],
}.items():
    path = root / name
    source = path.read_text()
    for before, after in changes:
        expected = 2 if before == 'style={{ color }}' else 1
        assert source.count(before) == expected, (name, before)
        source = source.replace(before, after)
    path.write_text(source)
