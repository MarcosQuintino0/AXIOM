import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { loadCatalog } from './observatory/catalog.js'
import { assessRouting, routingExam } from './observatory/exam.js'
import { groupHistory, loadMeasurements, parseLedger } from './observatory/history.js'
import { loadData } from './observatory/validation.js'

const root = process.cwd()
const skills = loadCatalog(root)
const [action, file] = process.argv.slice(2)
const folder = join(root, 'artifacts', 'skills-exam')
mkdirSync(folder, { recursive: true })

function emit(name: string, data: unknown) {
  const path = join(folder, name + '.json')
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
  console.log(path)
}

if (action === 'prepare' && !file) {
  const exam = routingExam(root, skills)
  emit('exercise', exam)
  emit('response-template', {
    protocol: exam.protocol,
    version: exam.version,
    date: '',
    model: '',
    source: '',
    answers: exam.tasks.map(({ id }) => ({ id, selected: '' })),
  })
} else if (action === 'score' && file) {
  const { measurements, assessment } = assessRouting(root, skills, loadData(file))
  const ledger = parseLedger(root, measurements, new Set(skills.map((skill) => skill.name)))
  groupHistory([...loadMeasurements(root, skills), ...ledger])
  emit('measurements', ledger)
  emit('assessment', assessment)
  console.log('Selection only: ' + assessment.eligibility)
  if (assessment.eligibility !== 'development-only') process.exitCode = 1
} else throw new Error('Use skills:exam -- prepare or skills:exam -- score <response.json>')
