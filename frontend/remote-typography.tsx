// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { TypographyControls } from '@/components/inspector/controls/TypographyControls'
import { GESTURE_QUIET_MS } from '@/components/inspector/elementWrite'
import { FIGURE_TEXT_BATCH_PROPS, FIGURE_TEXT_SINGLE_PROPS, type TypographyAdapter } from '@/components/inspector/typographyAdapter'
import { commonTextFields, isTextLikeSelection, overrideStateOf, readAcross } from '@/components/inspector/textStyleModel'
export { isTextLikeSelection }
import type { PanelObject } from '@/types/document'
import { TooltipProvider } from '@/components/ui/Tooltip'
import { ColorFieldContext } from '@/components/ui/colorPalette'
import { figureColorsOf, recommendedSwatches } from '@/lib/swatches'
import type { EditableField, Manifest, ManifestElement } from '@/lib/api'
import { aliasClearPlan } from '@/lib/aliasOverrides'
import { changeFigureFont, figureFontChoice } from '@/lib/figureFontChoice'
import { coerceTypography, propertyPathOf, withMachineFamilies, type TypographyProp } from '@/lib/typography'

const PROPS: Partial<Record<TypographyProp, string>> = {
  fontFamily: 'fontfamily', fontFallback: 'fontfamily', sizePt: 'fontsize',
  weight: 'weight', style: 'style', color: 'color', halign: 'ha',
}

type Patch = { gid: string; prop: string; value: unknown; identity?: string }
type Reset = Omit<Patch, 'value'>
export type TypographyOptions = {
  elements: ManifestElement[]
  manifest: Manifest
  overrides: Patch[]
  writable: boolean
  commit: (patches: Patch[], remove: Reset[]) => Promise<void> | void
}

export function typographyFields(element: ManifestElement): string[] {
  const available = new Set(element.editable.map((field) => field.prop))
  if (!available.has('fontfamily') && !available.has('fontsize')) return []
  return [...new Set(Object.values(PROPS))].filter((prop) => available.has(prop))
}

export function useRemoteTypography({elements, manifest, overrides, writable, commit}: TypographyOptions,
    batch = elements.length > 1, forceSize = false) {
  const [draft, setDraft] = useState<{prop: TypographyProp; value: unknown} | null>(null)
  const pending = useRef(false)
  const gesture = useRef(false)
  const staged = useRef<typeof draft>(null)
  const colorTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(colorTimer.current), [])
  const panel = {overrides} as PanelObject
  const allowed = batch ? FIGURE_TEXT_BATCH_PROPS : FIGURE_TEXT_SINGLE_PROPS
  const fields = commonTextFields(elements,[...new Set(allowed.map(prop => PROPS[prop]).filter((p): p is string => !!p))])
  const saved = (el: ManifestElement, prop: string) => overrides.findLast(p => p.gid === el.gid && p.prop === prop)
  const font = elements.map(el => {
    const field = el.editable.find(f => f.prop === 'fontfamily')
    const raw = saved(el,'fontfamily')?.value
    const choice = figureFontChoice(raw)
    const primary = choice?.primary ?? raw
    return {el,field,raw,choice,primary:Array.isArray(primary) ? primary[0] : typeof primary === 'string' ? primary : field?.value,
      fallback:choice?.fallback ?? ''}
  })
  const missing = [...new Set(font.flatMap(item => item.field?.options_unavailable ?? []))]
  const baseFamily = fields.get('fontfamily')
  const family = withMachineFamilies(baseFamily ? {...baseFamily, options_unavailable:missing} : undefined,manifest.font_families,manifest.font_family_names)
  const latin = new Set(manifest.font_latin_only_families ?? [])
  const hasFallback = font.some(item=>item.fallback)
  const same = (a: unknown,b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  const fontValue = (key: 'primary' | 'fallback'): ReturnType<TypographyAdapter['valueOf']> => {
    const first = font[0]?.[key]
    return font.some(item => !same(item[key],first)) ? {kind:'mixed'} : {kind:'uniform',value:first}
  }

  function fieldOf(prop: TypographyProp): EditableField | undefined {
    const path = PROPS[prop]
    if (!path || !allowed.includes(prop)) return
    if (prop === 'fontFamily' && hasFallback && family) {
      return {...family,options:family.options?.filter(name => latin.has(name) || font.some(item=>item.primary===name))}
    }
    if (prop === 'fontFallback') return font.every(item=>item.field?.font_fallback_selection) ? family : undefined
    return path === 'fontfamily' ? family : fields.get(path)
  }

  const keyOf = (p: Reset) => `${p.gid}\0${p.prop}`
  const removal = ({gid,prop}: Reset): Reset => {
    const identity = overrides.findLast(p => p.gid === gid && p.prop === prop)?.identity
    return {gid, prop, ...(identity ? {identity} : {})}
  }
  const target = (el: ManifestElement, prop: string): Reset => ({gid:el.gid,prop,...(el.identity ? {identity:el.identity} : {})})
  async function send(patches: Patch[], remove: Reset[] = []) {
    if (!writable || pending.current) return
    const removals = [...new Map([...remove,...aliasClearPlan(overrides,manifest,patches).map(removal)].map(p=>[keyOf(p),p])).values()]
    if (!patches.length && !removals.length) return
    pending.current = true
    try { await commit(patches,removals) }
    finally { pending.current = false; setDraft(null) }
  }

  function changeFont(part: 'primary' | 'fallback', next: unknown) {
    const field = fieldOf(part === 'primary' ? 'fontFamily' : 'fontFallback')
    if (!field || (next !== null && (typeof next !== 'string' || !field.options?.includes(next) ||
        field.options_unavailable?.includes(next) || (part === 'primary' && hasFallback && !latin.has(next))))) return
    const patches: Patch[] = [], remove: Reset[] = []
    for (const item of font) {
      const value = changeFigureFont(item.raw,part,next as string | null)
      if (same(value,item.raw)) continue
      const key = target(item.el,'fontfamily')
      if (value === null) remove.push(removal(key)); else patches.push({...key,value})
    }
    void send(patches,remove)
  }

  const legend = elements.length === 1 && elements[0].role === 'legend' ? elements[0] : undefined
  const legendSizeAliases = legend ? aliasClearPlan(overrides,manifest,[target(legend,'fontsize')]).map(removal) : []
  const needsWrite = (prop: string,value: unknown) => {
    const before = readAcross(panel,elements,prop,fields)
    return before.kind !== 'uniform' || !same(value,before.value) || (prop === 'fontsize' && (forceSize || legendSizeAliases.length > 0))
  }
  const update = (prop: string,value: unknown) => send(elements.map(el=>({...target(el,prop),value})))
  const resetField = (prop: string) => send([], [
    ...elements.filter(el=>saved(el,prop)).map(el=>removal(target(el,prop))),
    ...(prop === 'fontsize' ? legendSizeAliases : []),
  ])

  function write(prop: TypographyProp, value: unknown) {
    if (!writable || pending.current) return
    if (prop === 'fontFamily' || prop === 'fontFallback') {
      changeFont(prop === 'fontFamily' ? 'primary' : 'fallback', value)
      return
    }
    const field = fieldOf(prop)
    if (!field) return
    const valid = coerceTypography(prop, value, field)
    if (!valid.ok) return
    if (gesture.current || prop === 'color') {
      staged.current = {prop,value:valid.value}
      setDraft(staged.current)
      if (prop === 'color') {
        window.clearTimeout(colorTimer.current)
        colorTimer.current = window.setTimeout(finishGesture,GESTURE_QUIET_MS)
      }
    } else if (needsWrite(field.prop,valid.value)) {
      setDraft({prop,value:valid.value})
      void update(field.prop,valid.value)
    }
  }

  function cancelGesture() {
    window.clearTimeout(colorTimer.current)
    gesture.current = false
    staged.current = null
    setDraft(null)
  }

  function finishGesture() {
    window.clearTimeout(colorTimer.current)
    const last = staged.current
    gesture.current = false
    staged.current = null
    const field = last ? fieldOf(last.prop) : undefined
    if (!last || !field || !needsWrite(field.prop,last.value)) { setDraft(null); return }
    void update(field.prop,last.value)
  }

  const adapter: TypographyAdapter = {
    count: elements.length, kinds: ['figureText'], fieldOf,
    valueOf: (prop) => {
      const f = fieldOf(prop)
      if (!f) return {kind:'unsupported', reason:'not_in_manifest'}
      if (draft?.prop === prop) return {kind:'uniform',value:draft.value}
      if (prop === 'fontFamily' || prop === 'fontFallback') return fontValue(prop === 'fontFamily' ? 'primary' : 'fallback')
      const value = readAcross(panel,elements,f.prop,fields)
      return value.kind === 'unavailable' ? {kind:'unsupported',reason:'not_in_manifest'} : value
    },
    write, writeOnce: write,
    beginGesture: () => { gesture.current = writable && !pending.current; staged.current = null },
    cancelGesture,
    endGesture: finishGesture,
    overrideStateOf: (prop) => {
      if (prop === 'fontFallback' || prop === 'fontFamily') {
        const count = font.filter(item => prop === 'fontFallback' ? item.fallback : item.choice ? item.choice.primary !== null : item.raw !== undefined).length
        return !count ? 'none' : count === font.length ? 'all' : 'some'
      }
      const path = PROPS[prop]
      const status = path ? overrideStateOf(panel,elements,path) : 'none'
      return status === 'none' && prop === 'sizePt' && legendSizeAliases.length > 0 ? 'some' : status
    },
    reset: (prop) => {
      const path = PROPS[prop]
      if (prop === 'fontFamily' || prop === 'fontFallback') changeFont(prop === 'fontFamily' ? 'primary' : 'fallback',null)
      else if (path) void resetField(path)
    },
    resetFonts: () => { void resetField('fontfamily') },
    pathOf: (prop) => propertyPathOf('figureText',prop),
    unsupportedReason: (prop) => fieldOf(prop) ? null : 'not_in_manifest',
    fontFallbackShadowed: hasFallback && font.some(item=>typeof item.primary !== 'string' || !latin.has(item.primary)),
    unavailableOptions: (prop) => prop === 'fontFallback'
      ? [...new Set(font.map(item=>item.fallback).filter(name=>name && manifest.font_families && !family?.options?.includes(name)))]
      : fieldOf(prop)?.options_unavailable ?? [],
  }
  return adapter
}

export function TypographyHost({manifest,writable,children}: {manifest: Manifest; writable: boolean; children: ReactNode}) {
  return <TooltipProvider><ColorFieldContext.Provider value={{rich:true, documentColors:[],
    figureColors:figureColorsOf([manifest]), recommended:recommendedSwatches(null)}}>
    <div inert={!writable}>{children}</div>
  </ColorFieldContext.Provider></TooltipProvider>
}

export function InspectorTypography(options: TypographyOptions) {
  const adapter = useRemoteTypography(options)
  return <TypographyHost {...options}><TypographyControls adapter={adapter} labelWidth="grid" /></TypographyHost>
}

export function mountTypography(node: HTMLElement, options: TypographyOptions) {
  if (!options.elements.length) return
  const root = createRoot(node)
  root.render(<InspectorTypography {...options} />)
  return () => root.unmount()
}

