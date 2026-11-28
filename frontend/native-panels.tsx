// SPDX-License-Identifier: AGPL-3.0-only
import { createRoot } from 'react-dom/client'
import { FigureTextEntry, figureTextFields } from './figure-text-entry'
import { RelatedEntry, relatedFields } from './related-entry'
import { EmbeddedLegend, legendCardFields, legendLayoutFields } from './legend-entry'
import { EmbeddedLegendBinding, legendBindingFields } from './legend-binding-entry'
import { RemoteTickCard, tickCardFields } from './tick-entry'
import { InspectorTypography, typographyFields, type TypographyOptions } from './remote-typography'
import type { ManifestElement } from '@/lib/api'

type Options = Omit<TypographyOptions,'elements'> & {
  element: ManifestElement
  select: (gid: string) => void
}

export function createNativePanels(node: HTMLElement) {
  const root = createRoot(node)
  return {
    render: (options: Options) => {
      const {element,manifest} = options
      const legend = legendCardFields(manifest,element)
      const layout = legendLayoutFields(element)
      const ticks = tickCardFields(element)
      const binding = legendBindingFields(element)
      const related = relatedFields(manifest,element)
      const content = figureTextFields(element)
      const text = legend.length ? [] : typographyFields(element)
      root.render(<>
        {related.length > 0 && <RelatedEntry manifest={manifest} element={element} select={options.select} />}
        {content.length > 0 && <FigureTextEntry {...options} />}
        {legend.length + layout.length > 0 && <EmbeddedLegend {...options} />}
        {ticks.length > 0 && <RemoteTickCard {...options} />}
        {binding.length > 0 && <EmbeddedLegendBinding {...options} />}
        {text.length > 0 && <InspectorTypography {...options} elements={[element]} />}
      </>)
      return [...(related.length ? ['related'] : []),...legend,...layout,...ticks,...binding,...text,...content]
    },
    dispose: () => root.unmount(),
  }
}
