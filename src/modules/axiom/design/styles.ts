import { base } from './styles-base.js'
import { catalogStyles } from './styles-catalog.js'
import { controls } from './styles-controls.js'
import { data } from './styles-data.js'
import { evolution } from './styles-evolution.js'
import { flowStyles } from './styles-flow.js'
import { knowledgeStyles } from './styles-knowledge.js'
import { layout } from './styles-layout.js'
import { missionStyles } from './styles-missions.js'
import { repoStyles } from './styles-repos.js'
import { testsStyles } from './styles-tests.js'
import { workStyles } from './styles-work.js'

const shared = base + layout + controls + data
const screens = workStyles + flowStyles + testsStyles + evolution

/** The whole stylesheet of the panel, generated from the tokens. */
export const styles =
  shared + screens + catalogStyles + repoStyles + knowledgeStyles + missionStyles
