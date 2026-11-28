# SPDX-License-Identifier: AGPL-3.0-only
"""Give the staged upstream tick adapter a remote writer without changing its field rules."""
from pathlib import Path
import sys

root = Path(sys.argv[1]) / 'src/components/inspector'

for name, changes in {
    'tickAdapter.ts': [
        ('export function useTickAxisAdapter(', '''export interface RemoteTickWrites {
  write: (gid: string, prop: string, value: unknown, immediate: boolean) => void
  reset: (gid: string, prop: string) => void
  begin: () => void
  end: () => void
  cancel: () => void
}

export function useTickAxisAdapter('''),
        ('  axis: TickAxis,\n): TickAxisAdapter | null', '  axis: TickAxis,\n  remote?: RemoteTickWrites,\n): TickAxisAdapter | null'),
        ('    const value = lens.toScript(prop, pageValue)', '''    const value = lens.toScript(prop, pageValue)
    if (remote) {
      remote.write(gid, prop, value, immediate)
      return
    }'''),
        ('      gesture.end()\n    },\n    beginGesture: gesture.start,\n    endGesture: gesture.end,', '''      if (!remote) gesture.end()
    },
    beginGesture: remote?.begin ?? gesture.start,
    endGesture: remote?.end ?? gesture.end,
    cancelGesture: remote?.cancel,'''),
        ('    reset: (prop) => clearOverride(panel.id, gid, prop),', '    reset: (prop) => remote ? remote.reset(gid, prop) : clearOverride(panel.id, gid, prop),'),
    ],
    'controls/TickTaskCard.tsx': [
        ('  endGesture: () => void\n', '  endGesture: () => void\n  cancelGesture?: () => void\n'),
        ('          onScrubEnd={axis.endGesture}\n', '          onScrubEnd={axis.endGesture}\n          onScrubCancel={axis.cancelGesture}\n'),
    ],
}.items():
    path = root / name
    source = path.read_text()
    for old, new in changes:
        assert source.count(old) == 1, (name, old)
        source = source.replace(old, new)
    path.write_text(source)
