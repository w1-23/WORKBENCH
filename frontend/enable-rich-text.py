# SPDX-License-Identifier: AGPL-3.0-only
"""Adapt the original rich text controls to Workbench's strict CSP."""
from pathlib import Path
import sys

root = Path(sys.argv[1]) / 'src'
for name, changes in {
    'components/inspector/TextActions.tsx': [
        ('  onChange,\n}: {', '  onChange,\n  modal,\n}: {'),
        ('  onChange: (next: string) => void\n', '  onChange: (next: string) => void\n  modal?: boolean\n'),
        ('    <Menu\n', '    <Menu modal={modal}\n'),
    ],
    'lib/richEditor.ts': [
        ('export const richSchema', '''// CSSOM property assignments retain the pinned mark styles under strict CSP.
function styledMark(tag: string, mark: string, css: string) {
  const dom = document.createElement(tag)
  dom.dataset.rt = mark
  for (const declaration of css.split(';')) {
    const [name, value] = declaration.split(':')
    if (name && value) dom.style.setProperty(name, value)
  }
  return {dom, contentDOM: dom}
}

export const richSchema'''),
        ("['em', { 'data-rt': 'italic', style: 'font-style:italic' }, 0]", "styledMark('em', 'italic', 'font-style:italic')"),
        ("['strong', { 'data-rt': 'bold', style: 'font-weight:700' }, 0]", "styledMark('strong', 'bold', 'font-weight:700')"),
        ("['span', { 'data-rt': 'sup', style: scriptStyle(SUP_RISE) }, 0]", "styledMark('span', 'sup', scriptStyle(SUP_RISE))"),
        ("['span', { 'data-rt': 'sub', style: scriptStyle(-SUB_DROP) }, 0]", "styledMark('span', 'sub', scriptStyle(-SUB_DROP))"),
    ],
}.items():
    path = root / name
    source = path.read_text()
    for before, after in changes:
        assert source.count(before) == 1, (name, before)
        source = source.replace(before, after)
    path.write_text(source)
