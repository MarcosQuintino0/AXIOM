import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import type { discoverApi } from '../../src/modules/automation/api/discovery.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import type { ApiMap } from '../../src/modules/automation/maintenance/map/model.js'
import type { CandidatesReport } from '../../src/modules/automation/risk/candidates/index.js'
import { workspace } from '../support/maintenance-fixtures.js'

type Discovery = Awaited<ReturnType<typeof discoverApi>>

const java = `package lab;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/v2/loans")
class LoanController {
  @PostMapping("/open")
  Loan open(@Valid @RequestBody LoanRequest body) { return null; }
}

class LoanRequest {
  @NotNull
  @Min(1)
  @Max(10)
  Integer quantity;
}
`

const python = `from fastapi import APIRouter, FastAPI
from pydantic import BaseModel, Field

app = FastAPI()
router = APIRouter(prefix="/rooms")


class Room(BaseModel):
    seats: int = Field(ge=2, le=8)


@router.post("/new")
def create(room: Room):
    return room


app.include_router(router, prefix="/v1")
`

test('plans field candidates and unproven operations from code without a contract', async (t) => {
  const { root, save, request } = workspace(t)
  save('code/LoanController.java', java)
  save('code/rooms.py', python)
  const inventory = save('qa/fontes.json', {
    schema: 1,
    delivery: {
      organization: 'lab',
      product: 'emprestimos',
      version: '1',
      environment: 'local',
      profile: 'api',
      components: { api: 'v1' },
    },
    sources: [
      { id: 'loans', kind: 'backend', path: 'code/LoanController.java' },
      { id: 'rooms', kind: 'backend', path: 'code/rooms.py' },
    ],
  })
  const discovery = (await automationCommand(root, ['api', 'discover', inventory])) as Discovery
  assert.deepEqual(
    discovery.operations.map(({ operation }) => operation),
    ['POST /v1/rooms/new', 'POST /v2/loans/open'],
  )
  const saved = save('qa/descoberta.json', discovery)
  const report = (await automationCommand(root, [
    'risk',
    'candidates',
    '--discovery',
    saved,
  ])) as CandidatesReport
  for (const [endpoint, field, below] of [
    ['POST /v2/loans/open', 'quantity', 0],
    ['POST /v1/rooms/new', 'seats', 1],
  ] as const) {
    const own = report.candidates.filter((item) => item.endpoint === endpoint)
    const limit = own.find((item) => item.technique === 'minimum' && item.variant === 'below')
    assert.equal(limit?.field, field, endpoint)
    assert.deepEqual(limit?.input, { mode: 'literal', value: below })
    assert.ok(own.some((item) => item.technique === 'omission' && item.status === 'candidate'))
    // A POST alone never proves that something is stored.
    assert.ok(own.some((item) => item.technique === 'persistence' && item.status === 'gap'))
  }
  assert.ok(report.candidates.every((item) => item.expected === null))
  assert.equal(report.complete, false)

  const path = request({ inventory })
  const { directory } = (await automationCommand(root, ['maintenance', 'map', path])) as {
    directory: string
  }
  const map = JSON.parse(readFileSync(join(directory, 'mapa-api.json'), 'utf8')) as ApiMap
  assert.deepEqual(map.summary.presence, { confirmed: 0, candidate: 2, unknown: 1 })
})
