import { base } from './styles-base.js'
import { controls } from './styles-controls.js'
import { data } from './styles-data.js'
import { evolution } from './styles-evolution.js'
import { flowStyles } from './styles-flow.js'
import { layout } from './styles-layout.js'
import { testsStyles } from './styles-tests.js'
import { workStyles } from './styles-work.js'

/** The whole stylesheet of the panel, generated from the tokens. */
export const styles =
  base + layout + controls + data + workStyles + flowStyles + testsStyles + evolution
