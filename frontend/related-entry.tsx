// SPDX-License-Identifier: AGPL-3.0-only
import { RelatedRow, relatedGids } from '@/components/inspector/ElementInspector'
import type { Manifest, ManifestElement } from '@/lib/api'

export function relatedFields(manifest: Manifest, element: ManifestElement): string[] {
  return relatedGids(manifest, element).length ? ['related'] : []
}

export function RelatedEntry({manifest, element, select}: {
  manifest: Manifest
  element: ManifestElement
  select: (gid: string) => void
}) {
  return <RelatedRow manifest={manifest} element={element} onSelect={select} />
}
