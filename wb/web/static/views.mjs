// SPDX-License-Identifier: AGPL-3.0-only
import {api} from './api.mjs?v=2';
import {createNativeEditor} from './inspector-fields.mjs?v=10';
import {upstreamPanel, withIdentity} from './tavotto-bridge.mjs';

export const cardOrdinal = card => Number.isInteger(card.figure_ordinal) && card.figure_ordinal >= 0 ? String(card.figure_ordinal + 1) : '—';
export const cardEditable = card => card?.source_state === 'verified' && ['native','semantic'].includes(card.capability);

export const $ = id => document.getElementById(id);
const MODES = {semantic:'语义编辑',partial:'部分可编辑',layout_only:'静态 / 排版受限',preview_only:'仅预览'};
export const make = (tag, text, cls) => Object.assign(document.createElement(tag), {textContent:text ?? '', className:cls ?? ''});
const hint = text => make('p', text, 'muted');

export function button(text, action, cls) {
  const el = make('button', text, cls);
  el.type = 'button';
  el.addEventListener('click', action);
  return el;
}

function rows(id, children, fallback) {
  $(id).replaceChildren(...(children.length ? children : [hint(fallback)]));
}

function item(title, caption, active, action) {
  const el = button('', action, 'row');
  const text = make('span', title, 'row-label');
  if (caption) text.append(make('small', caption));
  el.append(text);
  if (active) el.setAttribute('aria-current', 'true');
  return el;
}

export function listFigures(figures, active, open) {
  rows('figures', figures.map(f => item(f.name, `版本 ${f.revision}`, f.figure_id === active, () => open(f.figure_id))), '尚未导入图件。');
}

function solar(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns,'svg');
  svg.setAttribute('class','icon'); svg.setAttribute('aria-hidden','true');
  const use = document.createElementNS(ns,'use');
  use.setAttribute('href',`static/solar.svg#ui-${name}`);
  svg.append(use);
  return svg;
}

export function listCards(cards, open) {
  rows('assets', cards.flatMap(card => {
    const src = api.thumbnail(card.thumbnail_url);
    if (!src) return [];
    const editable = cardEditable(card);
    const el = item(card.label, `图 ${cardOrdinal(card)} · ${editable ? '可编辑' : '仅预览'}`, false, () => open(card));
    el.classList.add('preview-card');
    const img = make('img');
    img.alt = '';
    img.loading = 'lazy';
    img.src = src;
    img.addEventListener('error',() => {
      img.replaceWith(solar('image'));
      el.disabled = true;
      el.querySelector('small').textContent = '渲染缩略图不可用';
    },{once:true});
    el.prepend(img);
    return [el];
  }), '还没有准备好的图件预览。使用项目旁的 ＋ 从源文件准备。');
}

let elementTree;
export function listObjects(doc, selected, locks, editor, actions) {
  const root = $('object-list');
  const manifest = doc?.native_manifest;
  if (manifest && editor) {
    if (!elementTree) {
      root.replaceChildren(); root.classList.add('tavotto-tree');
      elementTree = editor.createElementTree(root);
    }
    elementTree.render({panel:upstreamPanel(doc,locks),manifest,selected,
      select:actions.select,lock:actions.lock,visibility:actions.visibility});
    return;
  }
  elementTree?.dispose(); elementTree = null; root.classList.remove('tavotto-tree');
  rows('object-list', manifest ? [] : (doc?.objects ?? []).map(object =>
    item(object.label, '', actions.textId === object.id, () => actions.selectText(object.id))),
    manifest ? 'Tavotto 元素树未加载。' : doc ? '此图件没有可列出的对象。' : '打开图件后可在这里选取对象。');
}

export function listHistory(versions, doc, head, actions) {
  rows('version-list', versions.map(version => {
    const label = make('span', version.name || `版本 ${version.revision}`);
    if (version.name) label.append(make('small',`版本 ${version.revision}`));
    const date = new Date(typeof version.created_at === 'string' ? version.created_at.replace(' ', 'T') + (version.created_at.includes('T') ? '' : 'Z') : version.created_at * 1000);
    if (!Number.isNaN(date.getTime())) label.append(make('small', date.toLocaleString('zh-CN')));
    const active = version.revision === doc?.revision;
    const latest = version.revision === head;
    const open = button(active ? '正在查看' : latest ? '查看最新' : '查看', () => actions.view(version.revision));
    open.disabled = active;
    const row = make('div', '', 'version');
    const controls = make('div','','actions');
    controls.append(open,button('命名',() => actions.name(version)));
    if (!latest) controls.append(button('恢复',() => actions.restore(version.revision)));
    row.append(label,controls);
    return row;
  }), doc ? '暂无可显示的历史。' : '尚未打开图件。');
}

function field(labelText, value, jsonValue = false) {
  const label = make('label', labelText);
  const type = typeof value;
  const input = make(type === 'string' ? 'textarea' : 'input');
  if (type === 'string') { input.rows = 2; input.value = value; }
  else if (type === 'boolean') { input.type = 'checkbox'; input.checked = value; }
  else if (type === 'number') { input.type = 'number'; input.step = 'any'; input.required = true; input.value = value; }
  else { input.value = JSON.stringify(value ?? null); input.required = true; }
  label.append(input);
  if (jsonValue && type === 'object') label.append(make('small', '使用 JSON 表示数组、对象或空值。'));
  const read = () => type === 'boolean' ? input.checked : type === 'number' ? input.valueAsNumber : type === 'string' ? input.value : JSON.parse(input.value);
  return {label, input, read};
}

function textEditor(pane, object, write, onSave) {
  const text = object.properties.text;
  if (typeof text !== 'string') { pane.append(hint('无文字属性。')); return; }
  const form = make('form', '', 'form-fields');
  const {label, input, read} = field('文字内容', text);
  input.maxLength = 500;
  input.disabled = !write;
  form.append(label);
  if (write) form.append(Object.assign(make('button', '保存文字', 'primary'), {type:'submit'}));
  form.addEventListener('submit', e => { e.preventDefault(); onSave({[object.id]:{text:read()}}, form); });
  pane.append(form);
}

let disposeTypography, nativePanel;
export function inspector(doc, selected, editor, historical, locks, actions) {
  const pane = $('properties');
  const object = selected?.kind === 'native' ? doc?.native_manifest?.elements.find(el=>el.gid===selected.id) : null;
  const nativeKey = object ? JSON.stringify([doc.figure_id, object.gid, object.identity, historical ? doc.revision : null]) : null;
  if (!nativeKey || nativePanel?.key !== nativeKey || nativePanel?.editor !== editor) {
    disposeTypography?.();
    disposeTypography = null;
    nativePanel = null;
    pane.replaceChildren();
  }
  $('mode').hidden = !doc;
  $('mode').textContent = MODES[doc?.editability] ?? '';
  if (doc) {
    const write = !historical && doc.editability !== 'preview_only';
    const {kind, id} = selected ?? {};
    if (historical && !nativePanel) pane.append(make('p', '正在查看历史快照。恢复后会创建新版本。', 'disabled-note'));
    if (kind === 'group' && editor) {
      const mount = make('div','','tavotto-group');
      pane.append(mount);
      disposeTypography = editor.showGroupPage(mount,upstreamPanel(doc,locks),doc.native_manifest,id,
        write && doc.native_editability !== 'preview_only', gid => actions.select(gid,false),
        patches => actions.commitSelection(doc,withIdentity(doc.native_manifest,patches)));
    } else if (kind === 'multiple') {
      const elements = selected.gids.map(gid => doc.native_manifest?.elements.find(el=>el.gid===gid));
      const textOnly = editor && elements.every(Boolean) && editor.isTextLikeSelection(elements);
      pane.append(hint(`已选 ${selected.gids.length} 个元素。可在画布上拖动选区。`));
      if (textOnly) {
        const mount = make('div','','tavotto-typography');
        pane.append(mount);
        disposeTypography = editor.mountTypography(mount,{elements,manifest:doc.native_manifest,overrides:doc.native_overrides ?? [],
          writable:write && doc.native_editability !== 'preview_only',
          commit:(patches,remove)=>actions.typographySave(doc,selected,patches,remove)});
      }
    } else if (object) {
      if (!nativePanel) {
        const title = make('h3');
        pane.append(title);
        const fields = createNativeEditor(pane, editor);
        nativePanel = {key:nativeKey,editor,title,fields};
        disposeTypography = fields.dispose;
      }
      nativePanel.title.textContent = object.label || id;
      nativePanel.fields.render(object, write && doc.native_editability !== 'preview_only', actions.nativeSave, {
        manifest:doc.native_manifest, overrides:doc.native_overrides ?? [],
        select: gid => actions.select(gid,false),
        commit:(patches,remove) => actions.typographySave(doc,selected,patches,remove),
      });
    } else if (kind === 'text') {
      const object = doc.objects.find(o => o.id === id);
      if (object) {
        pane.append(make('h3', object.label || id));
        textEditor(pane, object, write && object.editable.includes('text'), actions.textSave);
      }
    } else pane.append(hint('从对象列表或画布选取。此处只显示服务公开的属性。'));
  } else pane.append(hint('打开图件后，这里将显示版本对应的属性。'));
  const notes = $('limitations');
  notes.replaceChildren(make('h3', '功能边界', 'subsection'));
  const items = [ ...(doc?.limitations ?? []), '不支持多图页面排版、手工图层与分组、项目包或源脚本写回。' ];
  if (doc && !doc.native_manifest) items.push('当前图件不支持 Tavotto 图内元素选择。');
  if (doc?.editability === 'preview_only') items.push('当前图件仅预览，不能保存编辑。');
  const ul = make('ul');
  ul.append(...items.map(note => make('li', note)));
  notes.append(ul);
}
