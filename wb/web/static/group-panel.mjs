// SPDX-License-Identifier: AGPL-3.0-only
// Inspector page for one engine-declared group: selection, locking, atomic
// move/scale and batch styling. Only properties every member publishes are
// offered, and a value the members disagree on is shown as explicitly
// inconsistent instead of being replaced by the first member's value.
export const BATCH_PROPS = ['color', 'facecolor', 'edgecolor', 'linecolor', 'linewidth',
  'alpha', 'fontfamily', 'fontsize', 'weight', 'style', 'ha', 'va'];

const PROP_NAMES = {
  color: '颜色', facecolor: '填充色', edgecolor: '边线色', linecolor: '线条颜色', linewidth: '线宽',
  alpha: '不透明度', fontfamily: '字体', fontsize: '字号', weight: '字重', style: '字形',
  ha: '水平对齐', va: '垂直对齐',
};

export const propName = prop => PROP_NAMES[prop] ?? prop;

function make(tag, text = '', cls = '') {
  return Object.assign(document.createElement(tag), {textContent: text, className: cls});
}

function button(text, cls, action) {
  const el = make('button', text, cls);
  el.type = 'button';
  if (action) el.addEventListener('click', action);
  return el;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Properties published by every member, with their per-member values. */
export function commonProps(elements) {
  const members = (elements ?? []).filter(Boolean);
  if (!members.length) return [];
  const found = new Map();
  for (const element of members) {
    for (const field of element.editable ?? []) {
      if (!BATCH_PROPS.includes(field.prop)) continue;
      const entry = found.get(field.prop) ?? {prop: field.prop, spec: field, values: []};
      entry.values.push(field.value);
      found.set(field.prop, entry);
    }
  }
  return BATCH_PROPS.flatMap(prop => {
    const entry = found.get(prop);
    if (!entry || entry.values.length !== members.length) return [];
    const [first] = entry.values;
    return [{prop, spec: entry.spec, values: entry.values, consistent: entry.values.every(value => same(value, first))}];
  });
}

function kindOf(spec, value) {
  if (spec?.type === 'enum' || Array.isArray(spec?.options)) return 'enum';
  if (spec?.type === 'color') return 'color';
  if (spec?.type === 'number' || typeof value === 'number') return 'number';
  if (spec?.type === 'bool' || typeof value === 'boolean') return 'select';
  return 'text';
}

function control(entry) {
  const {spec, values, consistent} = entry;
  const value = values[0];
  const kind = kindOf(spec, value);
  let field;
  if (kind === 'enum') {
    field = make('select');
    const options = [...new Set([...(spec.options ?? []), ...values])];
    field.append(new Option(consistent ? '' : '成员取值不一致，请选择', ''));
    field.append(...options.map(option => new Option(String(option), JSON.stringify(option))));
    field.value = consistent ? JSON.stringify(value) : '';
  } else if (kind === 'color' && consistent && /^#[0-9a-f]{6}$/i.test(String(value))) {
    field = make('input');
    field.type = 'color';
    field.value = value;
  } else if (kind === 'number') {
    field = make('input');
    field.type = 'number';
    field.step = 'any';
    field.placeholder = consistent ? '' : '成员取值不一致';
    field.value = consistent ? String(value) : '';
  } else if (kind === 'select') {
    field = make('select');
    field.append(new Option(consistent ? '' : '成员取值不一致，请选择', ''));
    field.append(new Option('是', 'true'), new Option('否', 'false'));
    field.value = consistent ? String(value) : '';
  } else {
    field = make('input');
    field.type = 'text';
    field.placeholder = consistent ? '' : '成员取值不一致，请填写要应用的取值';
    field.value = consistent ? String(value) : '';
  }
  field.dataset.groupProp = entry.prop;
  return {field, kind};
}

function readControl(field, kind) {
  if (kind === 'enum') {
    if (field.value === '') throw new Error('请先选择要应用的取值。');
    return JSON.parse(field.value);
  }
  if (kind === 'number') {
    const value = Number(field.value);
    if (field.value === '' || !Number.isFinite(value)) throw new Error('请填写有效的数值。');
    return value;
  }
  if (kind === 'select') {
    if (field.value === '') throw new Error('请先选择要应用的取值。');
    return field.value === 'true';
  }
  if (kind === 'color') {
    const value = String(field.value).trim();
    if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
    throw new Error('请输入六位十六进制颜色，例如 #336699。');
  }
  if (field.value === '') throw new Error('请填写要应用的取值。');
  return field.value;
}

function memberList(elements, locks, actions) {
  const list = make('div', '', 'group-members');
  list.append(...elements.map(element => {
    const item = button('', 'row group-member', () => actions.selectMember(element.gid));
    item.dataset.groupMember = element.gid;
    item.append(make('span', element.label || element.gid, 'row-label'));
    if (locks.has(element.gid)) item.append(make('small', '已锁定'));
    return item;
  }));
  return list;
}

/** `actions`: selectAll, clearSelection, toggleLock, move({dx,dy}), scale(factor), style(prop, value), selectMember. */
export function renderGroupPanel(mount, {group, elements, writable, locked, locks, actions}) {
  const members = (elements ?? []).filter(Boolean);
  const page = make('div', '', 'group-page');
  page.dataset.groupPage = group.gid;
  page.append(make('h3', group.label || group.gid));
  page.append(make('p', `${members.length} 个成员 · 组操作会同时修改全部成员，并保存为一个新版本。`, 'muted'));
  const tools = make('div', '', 'actions group-actions');
  tools.append(button('全选成员', 'quiet group-select-all', actions.selectAll),
    button('取消选择', 'quiet group-clear', actions.clearSelection));
  const lock = button(locked ? '解除锁定' : '锁定组', locked ? 'primary group-lock' : 'quiet group-lock',
    () => writable && actions.toggleLock());
  lock.dataset.groupLock = group.gid;
  lock.setAttribute('aria-pressed', String(locked));
  lock.disabled = !writable;
  tools.append(lock);
  page.append(tools);
  if (locked) {
    const note = make('p', '已锁定：组的移动、缩放与批量样式暂不可用。', 'disabled-note');
    note.dataset.groupBlocked = 'locked';
    page.append(note);
  }

  const move = make('form', '', 'group-move');
  move.append(make('h4', '整体移动（mm）', 'property-heading'));
  const dx = make('input'), dy = make('input');
  Object.assign(dx, {type: 'number', step: 'any', value: '0', placeholder: '水平'});
  Object.assign(dy, {type: 'number', step: 'any', value: '0', placeholder: '垂直'});
  dx.dataset.groupDx = 'true';
  dy.dataset.groupDy = 'true';
  dx.disabled = dy.disabled = !writable || locked;
  const moveButton = button('应用移动', 'primary', event => {
    event.preventDefault();
    if (!writable || locked) return;
    try {
      const along = Number(dx.value), down = Number(dy.value);
      if (!Number.isFinite(along) || !Number.isFinite(down)) throw new Error('请填写有效的移动距离。');
      if (along === 0 && down === 0) throw new Error('移动距离为 0，没有可保存的修改。');
      actions.move({dx: along, dy: down});
    } catch (error) { actions.error?.(error.message); }
  });
  moveButton.type = 'button';
  moveButton.dataset.groupMove = group.gid;
  moveButton.disabled = !writable || locked;
  const moveRow = make('div', '', 'fields');
  moveRow.append(dx, dy, moveButton);
  move.append(moveRow);

  const scale = make('form', '', 'group-scale');
  scale.append(make('h4', '整体缩放（%）', 'property-heading'));
  const factor = make('input');
  Object.assign(factor, {type: 'number', step: '1', min: '20', max: '400', value: '110'});
  factor.dataset.groupScale = 'true';
  factor.disabled = !writable || locked;
  const scaleButton = button('应用缩放', 'primary', event => {
    event.preventDefault();
    if (!writable || locked) return;
    const percent = Number(factor.value);
    if (!Number.isFinite(percent) || percent < 20 || percent > 400) { actions.error?.('缩放比例需在 20%–400% 之间。'); return; }
    if (Math.abs(percent - 100) < 0.5) { actions.error?.('缩放比例为 100%，没有可保存的修改。'); return; }
    actions.scale(percent / 100);
  });
  scaleButton.type = 'button';
  scaleButton.dataset.groupScaleApply = group.gid;
  scaleButton.disabled = !writable || locked;
  const scaleRow = make('div', '', 'fields');
  scaleRow.append(factor, scaleButton);
  scale.append(scaleRow);
  page.append(move, scale);

  const style = make('section', '', 'group-style');
  style.append(make('h4', '批量样式', 'property-heading'));
  const shared = commonProps(members);
  if (!shared.length) {
    style.append(make('p', '这些成员没有共同支持的样式属性。', 'muted'));
  } else {
    style.append(make('p', `只显示 ${members.length} 个成员共同支持的属性。`, 'muted'));
  }
  for (const entry of shared) {
    const rowEl = make('div', '', 'group-style-row');
    rowEl.dataset.groupStyleProp = entry.prop;
    const label = make('label', propName(entry.prop));
    const {field, kind} = control(entry);
    field.disabled = !writable || locked;
    label.append(field);
    rowEl.append(label);
    if (!entry.consistent) {
      const note = make('p', '成员取值不一致', 'form-error');
      note.dataset.groupInconsistent = entry.prop;
      rowEl.append(note);
    }
    const apply = button('应用', 'quiet', event => {
      event.preventDefault();
      if (!writable || locked) return;
      try { actions.style(entry.prop, readControl(field, kind)); }
      catch (error) { actions.error?.(error.message); }
    });
    apply.type = 'button';
    apply.dataset.groupStyleApply = entry.prop;
    apply.disabled = !writable || locked;
    rowEl.append(apply);
    style.append(rowEl);
  }
  page.append(style);
  page.append(make('h4', '成员', 'property-heading'));
  page.append(memberList(members, locks, actions));
  mount.replaceChildren(page);
  return page;
}
