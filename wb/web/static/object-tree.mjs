// SPDX-License-Identifier: AGPL-3.0-only
// Group-first navigator for one native document. Groups declared by the engine
// are the only top level; members hang under their group and everything the
// engine did not group sits in one collapsed bucket, never flat at the root.
const ROLE_NAMES = {
  figure: '整张图', axes: '子图', axes3d: '三维子图', title: '标题', text: '文字',
  axis_label: '轴标题', ticks: '刻度', ticklabel: '刻度文字', spine: '轴线', grid: '网格线',
  legend: '图例', legend_text: '图例文字', colorbar: '色条', colorbar_axis: '色条轴',
  line: '曲线', scatter: '散点', bar: '柱', bar_series: '柱系列', errorbar: '误差线',
  fill: '填充区域', image: '图像', annotation: '注释', patch: '图块', marker: '标记',
};

export const roleName = role => ROLE_NAMES[role] ?? '对象';
export const isGroupGid = (manifest, gid) => (manifest?.groups ?? []).some(group => group.gid === gid);

export function elementLabel(element) {
  if (!element) return '';
  const text = (element.editable ?? []).find(field => field.prop === 'text' || field.prop === 'label')?.value;
  const own = typeof text === 'string' && text.trim() ? text.trim().replace(/\s+/g, ' ') : (element.label ?? '').trim();
  const role = roleName(element.role);
  if (!own) return role;
  return own === role ? role : `${role}「${own.length > 26 ? own.slice(0, 25) + '…' : own}」`;
}

export function groupLabel(group, members) {
  const named = typeof group?.label === 'string' ? group.label.trim() : '';
  if (named) return named;
  const colorbar = group?.colorbar_gid || members.some(el => el.is_colorbar || el.role === 'colorbar');
  const panes = (group?.subplot_gids?.length ?? 0) || members.filter(el => el.role === 'axes' || el.role === 'axes3d').length;
  if (colorbar && panes) return `共享色条组（${panes} 个子图）`;
  if (panes > 1) return `${panes} 个子图组`;
  if (colorbar) return '色条组';
  return `组合（${members.length} 个成员）`;
}

/** Groups first, then one bucket for everything the engine left ungrouped. */
export function buildObjectTree(manifest) {
  const elements = manifest?.elements ?? [];
  const byGid = new Map(elements.map(element => [element.gid, element]));
  const claimed = new Set();
  const groups = [];
  for (const group of manifest?.groups ?? []) {
    const members = (group.members ?? []).map(gid => byGid.get(gid)).filter(Boolean);
    if (!members.length) continue;
    for (const member of members) claimed.add(member.gid);
    groups.push({gid: group.gid, label: groupLabel(group, members), group, members});
  }
  const ungrouped = elements.filter(element => element.gid !== 'figure' && !claimed.has(element.gid));
  return {figure: byGid.get('figure') ?? null, groups, ungrouped};
}

export function selectedGids(selected) {
  if (!selected) return [];
  if (selected.kind === 'multiple') return selected.gids ?? [];
  return selected.id ? [selected.id] : [];
}

const openGroups = new Set();
let ungroupedOpen = false;

export function resetTreeState() {
  openGroups.clear();
  ungroupedOpen = false;
}

function make(tag, text = '', cls = '') {
  return Object.assign(document.createElement(tag), {textContent: text, className: cls});
}

function actionButton(text, cls) {
  const el = make('button', text, cls);
  el.type = 'button';
  return el;
}

function row(level, gid, {selected, locked, label, extra = [], group = false}) {
  const row = make('div', '', group ? 'tree-row tree-row-group' : 'tree-row');
  row.dataset.el = gid;
  row.dataset.level = String(level);
  row.setAttribute('role', 'treeitem');
  row.setAttribute('aria-level', String(level));
  row.setAttribute('aria-selected', String(selected));
  row.style.setProperty('--level', String(level));
  row.append(...extra, label);
  if (locked) {
    const badge = make('span', '已锁定', 'tree-badge');
    badge.dataset.locked = gid;
    row.append(badge);
  }
  return row;
}

function labelButton(gid, text, attr) {
  const el = actionButton(text, 'tree-label');
  el.dataset[attr] = gid;
  el.append(make('span', text, 'tree-name'));
  el.dataset.treeLabel = gid;
  return el;
}

function elementRow(element, level, {selected, locks, actions}) {
  const gid = element.gid;
  const extra = [];
  const swatch = (element.editable ?? []).find(field => field.prop === 'color');
  if (typeof swatch?.value === 'string' && /^#[0-9a-f]{6}$/i.test(swatch.value)) {
    const dot = make('span', '', 'tree-swatch');
    dot.dataset.color = swatch.value.toLowerCase();
    dot.style.background = swatch.value;
    dot.setAttribute('aria-hidden', 'true');
    extra.push(dot);
  }
  const label = labelButton(gid, elementLabel(element), 'selectEl');
  const locked = locks.has(gid);
  const item = row(level, gid, {selected, locked, label, extra});
  if (actions.lock) {
    const lock = actionButton(locked ? '解锁' : '锁定', 'tree-action');
    lock.dataset.lockEl = gid;
    lock.setAttribute('aria-pressed', String(locked));
    lock.addEventListener('click', event => { event.stopPropagation(); actions.lock(gid); });
    item.append(lock);
  }
  if (actions.visibility) {
    const field = (element.editable ?? []).find(entry => entry.prop === 'visible');
    if (field) {
      const hidden = field.value === false;
      const toggle = actionButton(hidden ? '显示' : '隐藏', 'tree-action');
      toggle.dataset.visibilityEl = gid;
      toggle.addEventListener('click', event => {
        event.stopPropagation();
        actions.visibility(gid, hidden);
      });
      item.append(toggle);
    }
  }
  item.addEventListener('click', event => {
    if (event.target.closest('button')) return;
    actions.select(gid, event.shiftKey);
  });
  label.addEventListener('click', event => {
    event.stopPropagation();
    actions.select(gid, event.shiftKey);
  });
  return item;
}

function groupBlock(entry, index, {selected, locks, actions}) {
  const {gid, label, members} = entry;
  const expanded = openGroups.has(gid);
  const locked = locks.has(gid);
  const toggle = actionButton(expanded ? '▾' : '▸', 'tree-toggle');
  toggle.dataset.toggleGroup = gid;
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.setAttribute('aria-label', `${expanded ? '收起' : '展开'}${label}`);
  toggle.addEventListener('click', event => {
    event.stopPropagation();
    if (openGroups.has(gid)) openGroups.delete(gid); else openGroups.add(gid);
    actions.rerender();
  });
  const name = labelButton(gid, label, 'selectGroup');
  name.dataset.groupLabel = gid;
  const count = make('small', `${members.length} 个成员`, 'tree-count');
  const groupRow = row(index + 1, gid, {selected, locked, label: name, extra: [toggle], group: true});
  groupRow.append(count);
  if (actions.lockGroup) {
    const lock = actionButton(locked ? '解锁 ' + label : '锁定 ' + label, 'tree-action');
    lock.dataset.lockGroup = gid;
    lock.setAttribute('aria-pressed', String(locked));
    lock.addEventListener('click', event => { event.stopPropagation(); actions.lockGroup(gid); });
    groupRow.append(lock);
  }
  groupRow.addEventListener('click', event => {
    if (event.target.closest('button')) return;
    actions.select(gid, event.shiftKey);
  });
  name.addEventListener('click', event => {
    event.stopPropagation();
    actions.select(gid, event.shiftKey);
  });
  const block = make('div', '', 'tree-node');
  block.dataset.groupNode = gid;
  block.append(groupRow);
  if (expanded) {
    const children = make('div', '', 'tree-children');
    children.dataset.members = gid;
    children.append(...members.map(member => elementRow(member, index + 2, {selected, locks, actions})));
    block.append(children);
  }
  return block;
}

function ungroupedBlock(elements, level, context) {
  const details = make('details', '', 'tree-ungrouped');
  details.dataset.ungrouped = 'true';
  details.open = ungroupedOpen;
  details.addEventListener('toggle', () => { ungroupedOpen = details.open; });
  const summary = make('summary', '', 'tree-summary');
  summary.append(make('span', `未分组对象（${elements.length}）`, 'tree-name'));
  details.append(summary);
  const body = make('div', '', 'tree-children');
  body.append(...elements.map(element => elementRow(element, level, context)));
  details.append(body);
  return details;
}

/** Render the navigator. `actions` owns selection, locking and re-render. */
export function renderObjectTree(root, {doc, selected, locks, actions}) {
  const manifest = doc?.native_manifest;
  if (!manifest) {
    const objects = doc?.objects ?? [];
    if (!objects.length) {
      root.textContent = doc ? '此图件没有可列出的对象。' : '打开图件后可在这里选取对象。';
      return;
    }
    root.replaceChildren(...objects.map(object => {
      const el = actionButton(object.label || object.id, 'row');
      el.dataset.el = object.id;
      el.dataset.textObject = object.id;
      if (selected?.kind === 'text' && selected.id === object.id) el.setAttribute('aria-current', 'true');
      el.addEventListener('click', () => actions.selectText(object.id));
      return el;
    }));
    return;
  }
  const tree = buildObjectTree(manifest);
  const chosen = new Set(selectedGids(selected));
  const context = {selected: false, locks, actions};
  const parts = [];
  if (tree.figure) {
    const figureLabel = labelButton(tree.figure.gid, elementLabel(tree.figure), 'selectEl');
    const figureRow = row(1, tree.figure.gid, {selected: chosen.has(tree.figure.gid), locked: locks.has(tree.figure.gid),
      label: figureLabel, extra: [], group: true});
    parts.push(figureRow);
  }
  parts.push(...tree.groups.map((entry, index) => groupBlock(entry, index + 1, {
    selected: chosen.has(entry.gid), locks, actions,
  })));
  if (tree.ungrouped.length) parts.push(ungroupedBlock(tree.ungrouped, tree.groups.length + 2, context));
  const container = make('div', '', 'tree-groups');
  container.dataset.tree = 'elements';
  container.setAttribute('role', 'tree');
  container.setAttribute('aria-label', '图内对象');
  container.append(...parts);
  root.replaceChildren(container);
}
