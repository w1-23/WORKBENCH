// SPDX-License-Identifier: AGPL-3.0-only
import { Row } from '@/components/ui/Field'
import { containerLabelOf } from '@/components/inspector/ElementInspector'
import { LegendPositionPicker } from '@/components/inspector/controls/LegendPositionPicker'
import { LEGEND_SPACING_PROPS, LegendSpacingView } from '@/components/inspector/controls/LegendSpacingCard'
import { ResetChip, labeledWithState } from '@/components/inspector/controls/textRows'
import { INSPECTOR_LABEL_W } from '@/components/inspector/layout'
import { propLabel } from '@/components/inspector/roles/registry'
import { effectiveOverride } from '@/lib/effectiveOverride'
import { LEGEND_ANCHOR_PROP, LEGEND_PLACEMENT_PROPS, LEGEND_POSITION_PROPS, legendAnchorRange, legendPlacementOf, legendPlacementPlan,
  type LegendPlacement } from '@/lib/legendModel'
import type { Manifest, ManifestElement } from '@/lib/api'
import type { PanelObject } from '@/types/document'
import { useRemoteScalar, type NativeCommit } from './remote-native'

const canPlace = (element: ManifestElement) => !!element.editable.find(f=>f.prop==='loc' && f.options?.length)

export function legendLayoutFields(element: ManifestElement): string[] {
  if (element.role !== 'legend') return []
  const own = new Set(element.editable.map(f=>f.prop))
  return [...(canPlace(element) ? LEGEND_POSITION_PROPS : []),...LEGEND_SPACING_PROPS].filter(prop=>own.has(prop))
}

type Props = {
  panel: PanelObject
  element: ManifestElement
  manifest: Manifest
  commit: NativeCommit
}

export function LegendLayout({panel,element,manifest,commit}: Props) {
  const {gid,role} = element
  const writer = useRemoteScalar(panel,element,commit)
  const {fieldOf} = writer
  const target = (prop: string) => ({gid,prop})
  const loc = fieldOf('loc')
  const label = propLabel('loc',role)
  const placement = legendPlacementOf(panel,element)
  const positionModified = LEGEND_PLACEMENT_PROPS.some(prop=>effectiveOverride(panel.overrides,gid,prop))
  const place = (next: LegendPlacement) => {
    const plan = legendPlacementPlan(panel,[element],next)
    const changes = plan.set.filter(patch => {
      const current = effectiveOverride(panel.overrides,patch.gid,patch.prop)
      return !current || JSON.stringify(current.value) !== JSON.stringify(patch.value)
    })
    commit(changes,plan.remove)
  }
  return <>
    {loc?.options?.length && <div data-legend-position data-prop="loc" data-gid={gid}>
      <Row align="start" labelWidth={INSPECTOR_LABEL_W} label={labeledWithState(label,positionModified)}
        status={positionModified ? <ResetChip label={label} onReset={()=>commit([],LEGEND_PLACEMENT_PROPS.map(target))} /> : undefined}>
        <LegendPositionPicker value={placement.loc} options={loc.options} onChange={v=>place({loc:v,anchor:null})}
          ariaLabel={label} containerLabel={containerLabelOf(manifest,element)} anchor={placement.anchor}
          anchorSupported={!!fieldOf(LEGEND_ANCHOR_PROP)} anchorRange={legendAnchorRange(element)} onPlace={place} />
      </Row>
    </div>}
    <LegendSpacingView panel={panel} element={element} reset={writer.reset} writer={writer} />
  </>
}
