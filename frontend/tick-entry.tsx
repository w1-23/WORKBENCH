// SPDX-License-Identifier: AGPL-3.0-only
import { useRef, useState } from 'react'
import { TickTaskCard, TICK_CARD_PROPS } from '@/components/inspector/controls/TickTaskCard'
import { tickHostOf, useTickAxisAdapter, type RemoteTickWrites } from '@/components/inspector/tickAdapter'
import { TooltipProvider } from '@/components/ui/Tooltip'
import { effectiveOverride } from '@/lib/effectiveOverride'
import { readAxesTickModel, type SidePlan } from '@/lib/tickSides'
import type { Manifest, ManifestElement } from '@/lib/api'
import type { PanelObject, PanelOverride } from '@/types/document'

type Target = Pick<PanelOverride,'gid'|'prop'|'identity'>
type Options = {
  element: ManifestElement
  manifest: Manifest
  overrides: PanelOverride[]
  writable: boolean
  commit: (patches: PanelOverride[], remove: Target[]) => void | Promise<void>
}

export function tickCardFields(element: ManifestElement): string[] {
  if (element.role !== 'ticks' || !tickHostOf(element.gid)) return []
  return TICK_CARD_PROPS.filter(prop => element.editable.some(field => field.prop === prop))
}

export function RemoteTickCard({element, manifest, overrides, writable, commit}: Options) {
  const {gid} = element
  const host = tickHostOf(gid)!
  const [draft,setDraft] = useState<PanelOverride | null>(null)
  const scrub = useRef(false)
  const staged = useRef<PanelOverride | null>(null)
  const pending = useRef(false)
  const persisted = {id:'workbench-ticks',overrides} as PanelObject
  const panel = draft ? {...persisted,overrides:[...overrides.filter(p=>p.gid!==draft.gid || p.prop!==draft.prop),draft]} : persisted
  const model = readAxesTickModel(manifest,overrides,host.axesGid)

  async function save(patches: PanelOverride[], remove: Target[] = []) {
    if (!writable || pending.current) return
    const removals = remove.flatMap(({gid,prop}) => {
      const saved = overrides.findLast(p=>p.gid===gid && p.prop===prop)
      return saved ? [{gid,prop,...(saved.identity ? {identity:saved.identity} : {})}] : []
    })
    if (!patches.length && !removals.length) return
    pending.current = true
    try { await commit(patches,removals) }
    finally { pending.current = false }
  }
  function finish(write: boolean) {
    const next = staged.current
    staged.current = null
    scrub.current = false
    setDraft(null)
    if (!write || !next) return
    const before = effectiveOverride(overrides,gid,next.prop)?.value ?? element.editable.find(f=>f.prop===next.prop)?.value
    if (!Object.is(before,next.value)) void save([next])
  }

  const bridge: RemoteTickWrites = {
    begin: () => { scrub.current = writable && !pending.current },
    end: () => finish(true), cancel: () => finish(false),
    reset: (gid,prop) => { void save([],[{gid,prop}]) },
    write: (gid,prop,value,immediate) => {
      if (!writable || pending.current) return
      const patch = {gid,prop,value: value as PanelOverride['value'],...(element.identity ? {identity:element.identity} : {})}
      staged.current = patch
      if (scrub.current && !immediate) setDraft(patch)
      else finish(true)
    },
  }
  const axis = useTickAxisAdapter(panel,element,host.axis,bridge)
  const applyPlan = (plan: SidePlan) => {
    void save(plan.set.map(p => {
      const identity = manifest.elements.find(el=>el.gid===p.gid)?.identity
      return identity ? {...p,identity} : p
    }),plan.remove)
  }
  return axis && <TooltipProvider><div inert={!writable}>
    <TickTaskCard axes={[axis]} model={model} applyPlan={applyPlan} />
  </div></TooltipProvider>
}

