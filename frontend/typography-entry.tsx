// SPDX-License-Identifier: AGPL-3.0-only
import { initI18n } from '@/i18n'
import './typography.css'

initI18n('zh-CN')

export { isTextLikeSelection, mountTypography, typographyFields } from './remote-typography'
export * from './selection-entry'
export { createNativePanels } from './native-panels'
export { mountCanvasText } from './figure-text-entry'
