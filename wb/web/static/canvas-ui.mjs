// SPDX-License-Identifier: AGPL-3.0-only
import {previewPoint} from './api.mjs?v=2';
import {$, make} from './views.mjs?v=11';
import {upstreamPanel, withIdentity} from './tavotto-bridge.mjs';
import {drawRulers, movePatch, moveTarget, nativePatch, nativeText, nativeWritable, visibleBounds} from './viewport.mjs?v=3';

export function createCanvas({state, latest, pick, selectGid, setSelection, save, error}) {
  const stage = $('stage'), paper = $('paper'), image = $('preview'), inline = $('inline-form');
  let box, pointer, drag, lastDragAt = 0, raf = 0, editor;
  const currentId = () => state.selected?.kind === 'native' ? state.selected.id : null;
  const currentText = () => latest() && !state.locks.has(currentId()) ? nativeText(state.doc,currentId()) : null;
  const fraction = event => image.complete && image.naturalWidth ? previewPoint(image.getBoundingClientRect(),event.clientX,event.clientY) : null;
  const moveSet = hit => state.editor?.selectedMove(upstreamPanel(state.doc,state.locks),state.doc.native_manifest,state.gids,hit);
  const canMove = () => latest() && nativeWritable(state.doc) && (state.selected?.kind === 'group' || state.selected?.kind === 'multiple'
    ? moveSet()?.box : moveTarget(state.doc,currentId(),undefined,state.locks));
  function ruler() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      $('ruler-unit').textContent = drawRulers(stage,image,[$('ruler-x'),$('ruler-y')],state.doc,box,pointer);
    });
  }
  function placeOutline(bounds) {
    const overlay = $('outline');
    overlay.hidden = !bounds;
    if (!bounds) return;
    ['left','top','width','height'].forEach((prop,i) => overlay.style[prop] = `${bounds[i]*100}%`);
  }
  function selection() {
    const native = state.doc?.native_manifest;
    const ids = new Set(state.gids.flatMap(gid => gid === 'figure' ? [] : native?.groups?.find(g => g.gid === gid)?.members ?? [gid]));
    box = visibleBounds((native?.elements ?? []).filter(el => ids.has(el.gid)));
    paper.dataset.move = !!canMove();
    placeOutline(box);
    ruler();
  }
  function size() {
    if (state.doc && image.complete && image.naturalWidth && image.naturalHeight) {
      const w = Math.max(1,stage.clientWidth-52), h = Math.max(1,stage.clientHeight-98);
      paper.style.width = `${Math.max(1,Math.floor(Math.min(w,h*image.naturalWidth/image.naturalHeight)*state.zoom))}px`;
    }
    ruler();
    details();
  }
  function details() {
    const doc = state.doc;
    const mm = doc?.native_manifest?.size_mm;
    const entries = doc ? [
      ['图件',doc.name],['版本',String(doc.revision)],['绘图语言',doc.source?.language ?? '未知'],
      ['面板',String(doc.panels?.length ?? 0)],['预览像素',image.complete && image.naturalWidth ? `${image.naturalWidth} × ${image.naturalHeight}` : '未载入'],
      ['物理尺寸',Array.isArray(mm) ? mm.map(n => Number(n.toFixed(1))).join(' × ')+' mm' : '未提供'],['屏幕缩放',`${Math.round(state.zoom*100)}% · 相对于适合画布`],
    ] : [];
    $('canvas-details').replaceChildren(...entries.map(([key,value]) => {
      const row = make('div'); row.append(make('dt',key),make('dd',value)); return row;
    }));
  }
  function properties() {
    const pane = $('physical-controls');
    const element = state.doc?.native_manifest?.elements?.find(el => el.gid === 'figure' && el.role === 'figure');
    const fields = new Map((element?.editable ?? []).map(field => [field.prop,field.value]));
    const size = fields.get('size_mm'), color = fields.get('facecolor'), transparent = fields.get('transparent');
    const writable = latest() && nativeWritable(state.doc);
    const form = make('form','','form-fields');
    const specs = [];
    function addField(title,type,value,attrs = {}, target = form) {
      const label = make('label',title), input = make('input');
      Object.assign(input,{type,disabled:!writable,...attrs});
      if (type === 'checkbox') input.checked = value; else input.value = value;
      label.append(input); target.append(label); return input;
    }
    if (Array.isArray(size) && size.length === 2 && size.every(n => Number.isFinite(n) && n > 0)) {
      const row = make('div','','fields');
      const limits = {min:1,max:Math.max(400,...size),step:'any',required:true};
      const w = addField('宽度（mm）','number',size[0],{...limits,id:'canvas-width'},row);
      const h = addField('高度（mm）','number',size[1],{...limits,id:'canvas-height'},row);
      form.append(row);
      specs.push(['size_mm',size,() => [w.valueAsNumber,h.valueAsNumber]]);
    }
    if (typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color)) {
      const input = addField('原生背景色','color',color,{id:'canvas-color'});
      specs.push(['facecolor',color,() => input.value]);
    }
    if (typeof transparent === 'boolean') {
      const input = addField('透明背景','checkbox',transparent,{id:'canvas-transparent'});
      specs.push(['transparent',transparent,() => input.checked]);
    }
    pane.replaceChildren();
    if (!specs.length) {
      if (state.doc) pane.append(make('p','当前图件没有服务端可写的物理画布属性。','muted'));
      return;
    }
    pane.append(make('h3','图幅与背景','subsection'));
    if (writable) form.append(Object.assign(make('button','保存画布设置','primary'),{type:'submit',id:'canvas-save'}));
    form.addEventListener('submit',event => {
      event.preventDefault();
      if (!writable || state.pending) return;
      const patches = specs.flatMap(([prop,old,read]) => {
        const value = read();
        return JSON.stringify(value) === JSON.stringify(old) ? [] : [nativePatch(element,prop,value)];
      });
      if (patches.length) save(patches,form); else error('没有可保存的画布修改。',false);
    });
    pane.append(form);
  }
  function closeInline(focus = false) {
    const mounted = editor;
    editor = null;
    inline.hidden = true;
    mounted?.dispose();
    if (focus) stage.focus({preventScroll:true});
  }
  function openInline() {
    const text = currentText(), upstream = state.editor, doc = state.doc;
    if (!text || !upstream?.mountCanvasText || editor || state.pending || !box) return;
    ['left','top'].forEach((prop,i) => inline.style[prop] = `${Math.max(0,Math.min(i === 0 ? 1-250/paper.clientWidth : 1-115/paper.clientHeight,box[i]))*100}%`);
    inline.hidden = false;
    const mounted = upstream.mountCanvasText(inline,{
      element:text.element, manifest:doc.native_manifest, overrides:doc.native_overrides ?? [], writable:true,
      close:() => { if (editor === mounted) closeInline(inline.contains(document.activeElement)); },
      commit:patches => {
        if (editor !== mounted || state.pending || state.doc !== doc || !latest() || currentId() !== text.element.gid) return;
        return save(patches);
      },
    });
    editor = mounted;
  }
  function track(event, onMove, onEnd) {
    const base = state.doc;
    const bounds = image.getBoundingClientRect();
    drag = true;
    image.setPointerCapture(event.pointerId);
    state.editor.trackCanvas(event,(move,dx,dy) => {
      if (state.doc === base && !state.pending) onMove(move,dx/bounds.width,dy/bounds.height,bounds);
    },async (moved,up,cancelled) => {
      drag = false;
      if (image.hasPointerCapture(event.pointerId)) image.releasePointerCapture(event.pointerId);
      delete paper.dataset.dragging;
      delete $('outline').dataset.band;
      if (moved) lastDragAt = performance.now();
      try {
        if (!cancelled && state.doc === base && !state.pending) await onEnd(moved,up);
      } finally { placeOutline(box); }
    });
  }

  function startMove(event, target, tap) {
    const original = state.gids, manifest = state.doc.native_manifest;
    let delta = [0,0];
    const locks = [...state.locks];
    track(event,(move,dx,dy,bounds) => {
      if (move.shiftKey) [dx,dy] = state.editor.contentAxisLock(bounds,dx,dy);
      delta = [dx,dy];
      if (!target.box) return;
      paper.dataset.dragging = 'true';
      const [x,y,w,h] = target.box;
      placeOutline([x+dx,y+dy,w,h]);
    },async (moved,up) => {
      if (state.gids !== original || locks.length !== state.locks.size || locks.some(gid => !state.locks.has(gid))) return;
      if (!moved) { if (tap) selectGid(tap); return; }
      if (target.blocked) { error(target.blocked,false); return; }
      if (!latest() || !nativeWritable(state.doc)) return;
      if (target.move) {
        let saved;
        target.move(patches => { saved = save(withIdentity(manifest,patches)); })
          .commit(...delta,state.editor.carriesContents(up));
        await saved;
      } else {
        const patch = movePatch(target,...delta);
        if (patch) await save([patch]);
      }
    });
  }

  function beginBand(event, start) {
    const base = event.shiftKey ? state.gids : [];
    const manifest = state.doc.native_manifest;
    const locks = [...state.locks];
    track(event,(_move,dx,dy) => {
      const r = {x:start.x+Math.min(0,dx),y:start.y+Math.min(0,dy),w:Math.abs(dx),h:Math.abs(dy)};
      setSelection([...new Set([...base,...state.editor.bandGids(manifest,locks,r)])]);
      $('outline').dataset.band = 'true';
      placeOutline([r.x,r.y,r.w,r.h]);
    },moved => { if (!moved && !event.shiftKey) selectGid(manifest.elements.some(el=>el.gid==='figure') ? 'figure' : null); });
  }
  function buttons(disabled) {
    $('inline-open').disabled = disabled || !state.editor?.mountCanvasText || !currentText() || !box;
    const element = state.doc?.native_manifest?.elements?.find(el => el.gid === currentId());
    const normalized = state.selected?.kind === 'text' ? state.doc?.objects?.find(el => el.id === state.selected.id)?.properties?.text : null;
    const text = element?.editable?.find(field => field.prop === 'text')?.value ?? normalized;
    $('copy-text').disabled = disabled || typeof text !== 'string' || !navigator.clipboard?.writeText;
    return text;
  }
  $('copy-text').addEventListener('click',async () => {
    const text = buttons(state.pending);
    if (typeof text !== 'string' || state.pending) return;
    try { await navigator.clipboard.writeText(text); error('所选文字已复制。',false); }
    catch { error('浏览器未允许写入剪贴板。'); }
  });
  $('inline-open').addEventListener('click',openInline);
  image.addEventListener('pointerdown',event => {
    const upstream = state.editor, manifest = state.doc?.native_manifest;
    if (event.button !== 0 || !event.isPrimary || state.pending || drag || !upstream || !manifest) return;
    if (editor) {
      editor.finish();
      if (editor) closeInline();
      if (state.pending) return;
    }
    const point = fraction(event);
    if (!point) return;
    if (event.altKey && !event.shiftKey) { pick(point,true); return; }
    const hit = upstream.pickElementStack(manifest,point.x,point.y,[...state.locks])[0];
    if (hit && hit.gid !== 'figure' && event.shiftKey) { selectGid(hit.gid,true); return; }
    if (!hit || hit.gid === 'figure') { beginBand(event,point); return; }
    const group = moveSet(hit);
    if (group && latest() && nativeWritable(state.doc)) { startMove(event,group,group.tap); return; }
    if (!(state.gids.length > 1 && state.gids.includes(hit.gid))) selectGid(hit.gid);
    const target = latest() && moveTarget(state.doc,hit.gid,point,state.locks);
    if (target) startMove(event,target);
  });
  image.addEventListener('pointermove',event => { pointer = fraction(event); ruler(); });
  window.addEventListener('keydown',event => {
    if (event.key === 'Escape' && drag) { event.preventDefault(); state.editor.cancelActivePointerGesture(); }
  });
  image.addEventListener('pointerleave',() => { pointer = null; ruler(); });
  image.addEventListener('dblclick',event => {
    if (!event.altKey && !event.shiftKey && !(lastDragAt && performance.now()-lastDragAt < 240)) openInline();
  });
  for (const [id,mode] of [['grid-toggle','grid'],['ruler-toggle','rulers']]) {
    $(id).addEventListener('click',() => {
      const on = $(id).getAttribute('aria-pressed') !== 'true';
      $(id).setAttribute('aria-pressed',String(on));
      (mode === 'grid' ? paper : $('viewport')).dataset[mode] = String(on);
      if (mode === 'rulers') size();
    });
  }
  new ResizeObserver(size).observe(stage);
  stage.addEventListener('scroll',ruler,{passive:true});
  image.addEventListener('load',size);
  return {closeInline, selection, size, details, buttons, properties};
}
