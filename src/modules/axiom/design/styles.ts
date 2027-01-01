import { base } from './styles-base.js'
import { catalogStyles } from './styles-catalog.js'
import { controls } from './styles-controls.js'
import { coverageStyles } from './styles-coverage.js'
import { data } from './styles-data.js'
import { evolution } from './styles-evolution.js'
import { flowStyles } from './styles-flow.js'
import { galleryStyles } from './styles-gallery.js'
import { inboxStyles } from './styles-inbox.js'
import { investigateStyles } from './styles-investigate.js'
import { knowledgeStyles } from './styles-knowledge.js'
import { layout } from './styles-layout.js'
import { missionStyles } from './styles-missions.js'
import { notesStyles } from './styles-notes.js'
import { proofStyles } from './styles-proof.js'
import { qaQueueStyles } from './styles-qa-queue.js'
import { repoStyles } from './styles-repos.js'
import { resultsStyles } from './styles-results.js'
import { testsStyles } from './styles-tests.js'
import { v2Styles } from './styles-v2.js'
import { v2PageStyles } from './styles-v2-pages.js'
import { v2PanelStyles } from './styles-v2-panel.js'
import { workStyles } from './styles-work.js'
import { detailStyles } from './v2-detail-styles.js'

const shared = base + layout + controls + data
const screens = workStyles + flowStyles + testsStyles + evolution
const catalogs = catalogStyles + repoStyles + knowledgeStyles + missionStyles

/** The whole stylesheet of the panel, generated from the tokens. */
export const styles =
  shared +
  screens +
  catalogs +
  v2Styles +
  v2PanelStyles +
  v2PageStyles +
  detailStyles +
  galleryStyles +
  proofStyles +
  inboxStyles +
  notesStyles +
  qaQueueStyles +
  coverageStyles +
  resultsStyles +
  investigateStyles
