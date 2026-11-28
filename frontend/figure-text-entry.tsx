// SPDX-License-Identifier: AGPL-3.0-only
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { RichTextField } from '@/components/ui/RichTextField'
import { Row } from '@/components/ui/Field'
import { TooltipProvider } from '@/components/ui/Tooltip'
import { ResetChip, labeledWithState } from '@/components/inspector/controls/textRows'
import { TextCaseMenu } from '@/components/inspector/TextActions'
import { propLabel } from '@/components/inspector/roles/registry'
import { INSPECTOR_LABEL_W } from '@/components/inspector/layout'
import { figureTextCodec } from '@/lib/richEditor'
import { mathFontFollow } from '@/lib/figureMathFont'
import { effectiveOverride } from '@/lib/effectiveOverride'
import type { ManifestElement } from '@/lib/api'
import type { PanelObject, PanelOverride } from '@/types/document'
import type { TypographyOptions } from './remote-typography'
import { nativeCommit } from './remote-native'

type Options = Omit<TypographyOptions,'elements'> & {element: ManifestElement}

export function figureTextFields(element: ManifestElement): string[] {
  return element.editable.some(field=>field.prop==='text' && field.type==='text' && typeof field.value==='string') ? ['text'] : []
}

type EntryOptions = Options & {close?: () => void}

export const FigureTextEntry = forwardRef<() => void, EntryOptions>(function FigureTextEntry(
  {element,manifest,overrides,writable,commit,close}, ref,
) {
  const panel = {overrides} as PanelObject
  const {gid,role} = element
  const overridden = effectiveOverride(panel.overrides,gid,'text')
  const saved = String(overridden?.value ?? element.editable.find(field=>field.prop==='text')?.value ?? '')
  const [draft,setDraft] = useState<string | null>(null)
  const staged = useRef<string | null>(null)
  const host = useRef<HTMLDivElement>(null)
  const blurFrame = useRef(0)
  useEffect(()=>()=>cancelAnimationFrame(blurFrame.current),[])
  const apply = nativeCommit(manifest,overrides,writable,commit)
  const change = (text: string) => { staged.current = text; setDraft(text) }
  const finish = (next = staged.current) => {
    staged.current = null
    setDraft(null)
    if (next === null || next===saved) return
    const follow = mathFontFollow(panel,element,next)
    const patches: PanelOverride[] = [{gid,prop:'text',value:next}]
    if (follow) patches.unshift({gid,prop:'fontfamily',value:follow})
    apply(patches,[])
  }
  const dismiss = () => { finish(); close?.() }
  useImperativeHandle(ref,()=>dismiss)
  const isInside = (target: EventTarget | null) => target instanceof Element &&
    (host.current?.contains(target) || target.closest('[data-rich-pill], [role="menu"]'))
  // A Tab into the original formatting pill or the TeX mode switch is not the end of the edit.
  const blur = (target: EventTarget | null) => {
    if (isInside(target)) return
    if (target) dismiss()
    else {
      cancelAnimationFrame(blurFrame.current)
      blurFrame.current = requestAnimationFrame(()=>{
        if (!isInside(document.activeElement)) dismiss()
      })
    }
  }
  const submit = () => {
    dismiss()
    if (!close && document.activeElement instanceof HTMLElement) document.activeElement.blur()
    return true
  }
  const label = propLabel('text',role)
  const text = draft ?? saved
  const field = <RichTextField aria-label={label} maxRows={close ? 3 : 4} value={text} codec={figureTextCodec} sizePx={13}
    onChange={change} onEnter={submit} onEscape={submit} selectAllOnMount={!!close} testId="figure-text-content"
    extra={<TextCaseMenu text={text} onChange={next=>finish(next)} modal={false} />} />
  return <TooltipProvider><div ref={host} inert={!writable} data-native-rich-content onBlur={event=>blur(event.relatedTarget)}>
    {close ? field : <Row label={labeledWithState(label,!!overridden)} labelWidth={INSPECTOR_LABEL_W} align="start"
      status={overridden ? <ResetChip label={label} onReset={()=>{
        staged.current=null; setDraft(null); apply([],[{gid,prop:'text'}])
      }} /> : undefined}>{field}</Row>}
  </div></TooltipProvider>
})

export function mountCanvasText(node: HTMLElement, options: Options & {close: () => void}) {
  const root = createRoot(node)
  let finish: (() => void) | null = null
  root.render(<FigureTextEntry {...options} ref={value=>{finish=value}} />)
  return {finish: () => finish?.(), dispose: () => root.unmount()}
}
