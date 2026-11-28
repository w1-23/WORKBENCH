// SPDX-License-Identifier: AGPL-3.0-only
import { LEGEND_CARD_PROPS, LegendCardView, RemoteLegend } from '@/components/inspector/LegendCard'
import { withLegendFontSize } from '@/components/inspector/legendTypography'
import { effectiveOverride } from '@/lib/effectiveOverride'
import { legendEntryElements, legendEntryViews } from '@/lib/legendModel'
import type { Manifest, ManifestElement } from '@/lib/api'
import type { PanelObject } from '@/types/document'
import { TypographyHost, useRemoteTypography, type TypographyOptions } from './remote-typography'
import { LegendLayout } from './legend-layout'
import { nativeCommit } from './remote-native'
export { legendLayoutFields } from './legend-layout'

type Options = Omit<TypographyOptions, 'elements'> & {
  element: ManifestElement
  select: (gid: string) => void
}

export function legendCardFields(manifest: Manifest, element: ManifestElement): string[] {
  if (element.role !== 'legend' || !legendEntryElements(manifest,element.gid).length) return []
  return LEGEND_CARD_PROPS.filter(prop=>element.editable.some(field=>field.prop===prop))
}

export function EmbeddedLegend({element,select, ...options}: Options) {
  const {manifest,overrides,writable,commit} = options
  const panel = {id:'workbench-legend',overrides} as PanelObject
  const views = legendEntryViews(panel,manifest,element)
  const entries = useRemoteTypography({...options,elements:views.map(view=>view.element)},true)
  const size = useRemoteTypography({...options,elements:[element]},false,entries.valueOf('sizePt').kind === 'mixed')
  const typography = withLegendFontSize(entries,{
    fieldOf: () => size.fieldOf('sizePt'),
    read: () => { const current = size.valueOf('sizePt'); return current.kind === 'uniform' ? current.value : undefined },
    write: (_prop,value) => size.write('sizePt',value),
    writeOnce: (_prop,value) => size.writeOnce('sizePt',value),
    beginGesture:size.beginGesture, endGesture:size.endGesture, cancelGesture:size.cancelGesture,
  }, {
    legendOverridden: !!effectiveOverride(panel.overrides,element.gid,'fontsize'),
    reset: () => size.reset('sizePt'),
  })
  const bridge = {select,commit:nativeCommit(manifest,overrides,writable,commit)}
  return <TypographyHost manifest={manifest} writable={writable}><RemoteLegend.Provider value={bridge}>
    <LegendCardView panel={panel} legend={element} views={views} typography={typography} labelWidth="grid" />
    <LegendLayout panel={panel} element={element} manifest={manifest} commit={bridge.commit} />
  </RemoteLegend.Provider></TypographyHost>
}

