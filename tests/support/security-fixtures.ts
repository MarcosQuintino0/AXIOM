import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import type { SecurityMission } from '../../src/contracts/security.js'

/** Write a synthetic source tree into a fresh temporary folder. */
export function makeTree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'qa-sec-test-'))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
  return root
}

/** Valid loopback mission used as the base for scope and CLI tests. */
export function baseMission(overrides: Partial<SecurityMission> = {}): SecurityMission {
  return {
    alvo: { nome: 'loja-lab-teste', versao: '1.0.0' },
    autorizado_por: 'Responsável de teste',
    executor: 'Agente de teste',
    periodo: { inicio: '2020-01-01T00:00:00Z', fim: '2020-02-01T00:00:00Z' },
    intensidade: 'seguro',
    urls: ['http://127.0.0.1:8088'],
    fontes: [],
    exclusoes: [],
    limite_req_s: 5,
    max_minutos_por_ferramenta: 10,
    contato_parada: 'qa@example.test',
    ...overrides,
  }
}

export const NOW = new Date('2020-01-15T12:00:00Z')

export const expressApp = `
const express = require('express')
const { requireAuth } = require('./auth')
const router = express.Router()
router.use(requireAuth)
router.get('/items/:id', async (req, res) => {
  const row = await db.query(\`SELECT * FROM items WHERE id = \${req.params.id}\`)
  res.json(row)
})
router.post('/items/:id/pay', checkRole('admin'), payHandler)
router.get('/health', (req, res) => res.send('ok'))
const API_TOKEN = 'sk_live_abcdef1234567890'
module.exports = router
`

export const expressMain = `
const express = require('express')
const itemRoutes = require('./routes/items')
const app = express()
app.use('/api/v1', itemRoutes)
app.post('/webhook', (req, res) => { fetch(req.body.url); res.end() })
app.get('/go', (req, res) => res.redirect(req.query.next))
`

export const flaskApp = `
from flask import Flask, request
from flask_login import login_required
app = Flask(__name__)

@app.route('/reports/<int:report_id>', methods=['GET', 'POST'])
@login_required
def report(report_id):
    return cursor.execute("SELECT * FROM reports WHERE id = %s" % report_id)

@app.post('/import')
def import_data():
    import pickle
    return pickle.loads(request.data)
`

export const fastApiApp = `
from fastapi import APIRouter, Depends
router = APIRouter(prefix='/accounts')

@router.get('/{account_id}')
async def read(account_id: int, user=Depends(get_current_user)):
    return {}

@router.delete('/{account_id}')
async def remove(account_id: int):
    return {}
`
