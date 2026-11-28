// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from 'react'
import { GESTURE_QUIET_MS } from '@/components/inspector/elementWrite'
import { effectiveOverride } from '@/lib/effectiveOverride'
import type { Manifest, ManifestElement } from '@/lib/api'
import type { PanelObject, PanelOverride } from '@/types/document'
import type { TypographyOptions } from './remote-typography'

export type NativeTarget = Pick<PanelOverride,'gid'|'prop'>
export type NativeCommit = (patches: PanelOverride[], remove: NativeTarget[]) => void

export function nativeCommit(manifest: Manifest, overrides: TypographyOptions['overrides'],
    writable: boolean, commit: TypographyOptions['commit']): NativeCommit {
  return (patches,remove) => {
    if (!writable) return
    const changes = patches.map(patch=>{
      const identity = manifest.elements.find(el=>el.gid===patch.gid)?.identity
      return identity ? {...patch,identity} : patch
    })
    const removals = remove.flatMap(({gid,prop})=>{
      const saved = overrides.findLast(p=>p.gid===gid && p.prop===prop)
      return saved ? [{gid,prop,...(saved.identity ? {identity:saved.identity} : {})}] : []
    })
    if (changes.length || removals.length) void commit(changes,removals)
  }
}

export function useRemoteScalar(panel: PanelObject, element: ManifestElement, commit: NativeCommit) {
  const {gid} = element
  const [draft,setDraft] = useState<PanelOverride | null>(null)
  const scrub = useRef(false), staged = useRef<PanelOverride | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current),[])
  const fieldOf = (prop: string) => element.editable.find(f=>f.prop===prop)
  const readSaved = (prop: string) => {
    const current = effectiveOverride(panel.overrides,gid,prop)
    return current ? current.value : fieldOf(prop)?.value
  }
  const finish = (write: boolean) => {
    window.clearTimeout(timer.current)
    const last = staged.current
    staged.current = null
    scrub.current = false
    setDraft(null)
    if (write && last && !Object.is(readSaved(last.prop),last.value)) commit([last],[])
  }
  return {
    fieldOf, has: (prop: string)=>!!fieldOf(prop),
    read: (prop: string)=>draft?.prop===prop ? draft.value : readSaved(prop),
    isOverridden: (prop: string)=>!!effectiveOverride(panel.overrides,gid,prop),
    reset: (prop: string)=>{ finish(false); commit([],[{gid,prop}]) },
    beginGesture:()=>{scrub.current=true}, endGesture:()=>finish(true), cancelGesture:()=>finish(false),
    write:(prop: string,value: unknown)=>{
      if (typeof value !== 'string' && (typeof value !== 'number' || !Number.isFinite(value))) return
      const tween = fieldOf(prop)?.type === 'color'
      staged.current = {gid,prop,value}
      if (scrub.current || tween) setDraft(staged.current); else finish(true)
      if (tween) {
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(()=>finish(true),GESTURE_QUIET_MS)
      }
    },
  }
}
