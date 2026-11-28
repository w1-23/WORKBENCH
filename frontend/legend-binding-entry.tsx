// SPDX-License-Identifier: AGPL-3.0-only
import { LegendBindingControl } from '@/components/inspector/controls/LegendBindingControl'
import { LineStylePicker } from '@/components/inspector/controls/LineStylePicker'
import { MarkerPicker } from '@/components/inspector/controls/MarkerPicker'
import { ResetChip, labeledWithState } from '@/components/inspector/controls/textRows'
import { fieldVisible } from '@/components/inspector/presentation/registry'
import { propLabel } from '@/components/inspector/roles/registry'
import { INSPECTOR_LABEL_W } from '@/components/inspector/layout'
import { Row } from '@/components/ui/Field'
import { ColorField, NumberField } from '@/components/ui/Input'
import { detachPlan, restoreFollowPlan, entryBinding, LEGEND_ENTRY_STYLE_PROPS } from '@/lib/legendModel'
import type { ManifestElement } from '@/lib/api'
import type { PanelObject } from '@/types/document'
import { TypographyHost, type TypographyOptions } from './remote-typography'
import { nativeCommit, useRemoteScalar } from './remote-native'

type Options = Omit<TypographyOptions,'elements'> & { element: ManifestElement; select: (gid: string)=>void }
const bindingField = (element: ManifestElement) => !!element.legend_entry?.source_gid && element.editable.some(f=>f.prop==='binding')

export function legendBindingFields(element: ManifestElement): string[] {
  if (element.role !== 'legend_text') return []
  return [...(bindingField(element) ? ['binding'] : []),
    ...LEGEND_ENTRY_STYLE_PROPS.filter(p=>element.editable.some(f=>f.prop===p))]
}

export function EmbeddedLegendBinding({element,manifest,writable,overrides,commit,select}: Options) {
  const panel = {id:'workbench-legend-entry',overrides} as PanelObject
  const apply = nativeCommit(manifest,overrides,writable,commit)
  const writer = useRemoteScalar(panel,element,apply)
  const read = (prop: string) => prop==='binding' ? entryBinding(panel,element) : writer.read(prop)
  const follows = () => { const plan = restoreFollowPlan(element); apply(plan.set,plan.remove) }
  return <TypographyHost manifest={manifest} writable={writable}>
    <div className="flex flex-col gap-1.5" data-legend-binding-entry={element.gid}>
      {bindingField(element) && <LegendBindingControl panel={panel} manifest={manifest} element={element}
        onSetCustom={()=>apply(detachPlan(element),[])} onFollow={follows} onSelectSource={select} />}
      {LEGEND_ENTRY_STYLE_PROPS.map(prop=>{
        const field = writer.fieldOf(prop)
        if (!field || !fieldVisible(element.role,prop,{read,isOverridden:writer.isOverridden})) return null
        const label = propLabel(prop,element.role)
        const value = read(prop)
        const changed = writer.isOverridden(prop)
        const write = (v: unknown) => writer.write(prop,v)
        return <div key={prop} data-prop={prop} data-gid={element.gid}>
          <Row labelWidth={INSPECTOR_LABEL_W} label={labeledWithState(label,changed)}
            status={changed ? <ResetChip label={label} onReset={()=>writer.reset(prop)} /> : undefined}>
            {prop==='handle_color' ? <ColorField ariaLabel={label} value={String(value ?? '#000000')} onChange={write} onGestureEnd={writer.endGesture} />
              : prop==='handle_linestyle' ? <LineStylePicker ariaLabel={label} value={String(value ?? '')} options={field.options ?? []} onChange={write} />
              : prop==='handle_marker' ? <MarkerPicker ariaLabel={label} value={String(value ?? '')} options={field.options ?? []}
                  current={field.marker_current} original={field.marker_original} onChange={write} />
              : <NumberField half ariaLabel={field.unit ? `${label} (${field.unit})` : label} dataProp={prop}
                  value={Number(value ?? 0)} min={field.min} max={field.max} step={field.step ?? 1} unit={field.unit} precision={2}
                  onChange={write} onScrubStart={writer.beginGesture} onScrubEnd={writer.endGesture} onScrubCancel={writer.cancelGesture} />}
          </Row>
        </div>
      })}
    </div>
  </TypographyHost>
}

