// SPDX-License-Identifier: AGPL-3.0-only
export const editorReady = typeof document !== 'undefined' && document.getElementById('tavotto-editor')
  ? import('./tavotto-editor/editor.mjs?v=12').catch(error => {console.error('Tavotto editor failed to load',error); return null;})
  : Promise.resolve(null);

export const upstreamPanel = (doc,locks) => ({id:doc.figure_id,overrides:doc.native_overrides ?? [],lockedGids:[...locks]});

export function withIdentity(manifest,patches) {
  return patches.map(patch => {
    const identity = manifest.elements.find(el => el.gid === patch.gid)?.identity;
    return identity ? {...patch,identity} : patch;
  });
}
