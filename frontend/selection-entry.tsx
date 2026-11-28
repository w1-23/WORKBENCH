// SPDX-License-Identifier: AGPL-3.0-only
import { createRoot } from 'react-dom/client'
import { RemoteElementTree, TreeView } from '@/components/left/ElementTree'
import { GroupPage } from '@/components/inspector/GroupPage'
import { groupName } from '@/components/inspector/roles/registry'
import { TooltipProvider } from '@/components/ui/Tooltip'
import { carriesContents, contentAxisLock, cycleElementAt, groupMove, pickElementStack, trackPointer } from '@/canvas/interactions'
import { cancelActivePointerGesture } from '@/store/gestureCoordinator'
import { useUiStore } from '@/store/uiStore'
import { alignEntries, blockedGroupsIn, claimedBySelectedGroups, entryUnder, geomGid, groupBlockedMessage, isMultiSelectable, selectionHasGroup } from '@/lib/elementGeom'
import { segIntersectsRect } from '@/lib/elementGeom'
import { unionBox } from '@/lib/axesLayout'
import { geomHitsRect } from '@/lib/pathGeom'
import { formatMessage } from '@/i18n'
import type { Manifest, ManifestElement } from '@/lib/api'
import type { PanelObject, PanelOverride } from '@/types/document'
import type { PointerEvent as ReactPointerEvent } from 'react'

type PickPanel = Pick<PanelObject,'id'|'overrides'|'lockedGids'>
type TreeProps = { panel: PickPanel; manifest: Manifest; selected: string[];
  select: (gid: string | null, additive: boolean) => void; lock?: (gid: string) => void;
  visibility?: (gid: string, visible: boolean) => void }

export function createElementTree(node: HTMLElement) {
  const root = createRoot(node)
  return {
    render: (props: TreeProps) => root.render(<TooltipProvider><RemoteElementTree.Provider value={props}>
      <TreeView key={props.panel.id} panel={props.panel as PanelObject} manifest={props.manifest} chrome="bare" />
    </RemoteElementTree.Provider></TooltipProvider>),
    dispose: () => root.unmount(),
  }
}

export function showGroupPage(node: HTMLElement, panel: PickPanel, manifest: Manifest, gid: string,
    writable: boolean, select: (gid: string) => void, commit: (patches: PanelOverride[]) => void) {
  const group = manifest.groups?.find((g) => g.gid === gid)
  if (!group) return
  const root = createRoot(node)
  root.render(<TooltipProvider><h3>{groupName(group,manifest)}</h3>
    <GroupPage panel={panel as PanelObject} manifest={manifest} group={group} remote={{writable,select,commit}} />
  </TooltipProvider>)
  return () => root.unmount()
}

export function chooseGids(gids: string[], gid: string | null, additive: boolean) {
  if (!additive || !gid || gid === 'figure') return gid ? [gid] : []
  const ui = useUiStore.getState()
  // The Tavotto selector runs with the Workbench document's current selection.
  useUiStore.setState({selectedGids:gids})
  ui.toggleSelectedGid(gid)
  return useUiStore.getState().selectedGids
}

export { pickElementStack, cycleElementAt, cancelActivePointerGesture, contentAxisLock, carriesContents }

export function trackCanvas(event: PointerEvent, move: (e: PointerEvent, dx: number, dy: number) => void,
    end: (moved: boolean, e: PointerEvent, cancelled: boolean) => void) {
  const start = {clientX:event.clientX,clientY:event.clientY,nativeEvent:event} as ReactPointerEvent
  trackPointer(start,{onMove:(e,dx,dy) => { if (e.pointerId === event.pointerId) move(e,dx,dy) },
    onEnd:(moved,e,outcome) => end(moved,e,outcome.cancelled || e.pointerId !== event.pointerId)})
}

// Same selection arbitration as PanelView.onPrimaryDown. Its other branches
// (single-object edits and non-geometry actions) remain on their original paths.
export function selectedMove(panel: PickPanel, manifest: Manifest, gids: string[], hit?: ManifestElement) {
  const grouped = selectionHasGroup(manifest,gids)
  if (!grouped && gids.length < 2) return null
  const blocked = hit ? blockedGroupsIn(panel,manifest,gids).find(({group}) => entryUnder(manifest,group.members,hit) !== null) : undefined
  if (blocked) return {blocked:formatMessage(groupBlockedMessage(blocked.reason)),tap:hit?.gid}
  const entries = alignEntries(panel as PanelObject,manifest,gids)
  const claimed = claimedBySelectedGroups(manifest,gids)
  const groupKeys = entries.filter(e => claimed(e.key)).map(e => e.key)
  const loose = new Set(entries.filter(e => !claimed(e.key)).map(e => e.key))
  if (entries.length < 2 || (hit && entryUnder(manifest,groupKeys,hit) === null && !loose.has(geomGid(hit)))) return null
  return {
    box:unionBox(entries.map(entry => entry.box)),
    tap:grouped ? hit?.gid : undefined,
    ...(hit && {move: (commit: (patches: PanelOverride[]) => void) => groupMove(panel as PanelObject,entries,{manifest,commit})}),
  }
}

export function bandGids(manifest: Manifest, locks: string[], r: {x:number;y:number;w:number;h:number}) {
  return manifest.elements.filter((el) => {
    if (!isMultiSelectable(el,locks)) return false
    if (el.arrow_endpoints && el.arrow_endpoints.length >= 2) return segIntersectsRect(el.arrow_endpoints[0],el.arrow_endpoints[1],r)
    if (el.geometry) return geomHitsRect(el.geometry,r)
    const [bx,by,bw,bh] = el.bbox
    return el.role === 'axes' || el.role === 'axes3d'
      ? bx >= r.x && by >= r.y && bx + bw <= r.x + r.w && by + bh <= r.y + r.h
      : bx < r.x + r.w && bx + bw > r.x && by < r.y + r.h && by + bh > r.y
  }).map(el => el.gid)
}
