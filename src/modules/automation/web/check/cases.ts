import { INVARIANTS } from '../invariants.js'
import type { Plan } from '../plan.js'
import { alert, blocker, type Issue } from './model.js'

const UNSEEN_TEST =
  'Nenhum teste reconhecido. Ele fica em tests/TELA/assunto.spec.ts, usa o "test" exportado por ' +
  "suporte/teste.ts e tem o ID na etiqueta escrita por extenso, { tag: '@BUS-01' }, no teste ou em cada linha da lista."

export interface DeclaredTest {
  id: string
  file: string
  line?: number
  excluded: boolean
  /** Row that names the case, when the test runs over a table of values. */
  data?: unknown
}

function repeated(ids: string[]) {
  return [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))]
}

function identities(plan: Plan, tests: DeclaredTest[]) {
  const groups = [plan.fontes, plan.regras, plan.casos, plan.perguntas, plan.defeitos]
  const inPlan = groups.flatMap((items) => repeated(items.map(({ id }) => id)))
  return [
    ...inPlan.map((id) => blocker('id-repetido', id, 'Use um ID único no plano.')),
    ...repeated(tests.map(({ id }) => id)).map((id) =>
      blocker('id-repetido', id, 'Cada ID de caso tem um único teste. Separe ou renomeie.'),
    ),
  ]
}

function ruleIssues(plan: Plan) {
  const covered = new Set(plan.casos.map(({ regra }) => regra))
  const skipped = new Set(plan.semTeste.map(({ regra }) => regra))
  const asked = (id: string) =>
    plan.perguntas.some(
      // Whole ID only: a question about R10 does not answer for R1.
      (item) =>
        item.regra === id ||
        `${item.duvida} ${item.impacto}`.split(/[^\p{L}\p{N}_-]+/u).includes(id),
    )
  const known = new Set(plan.regras.map(({ id }) => id))
  return [
    ...plan.regras
      .filter(({ id }) => !covered.has(id) && !skipped.has(id) && !asked(id))
      .map(({ id }) =>
        blocker('regra-sem-caso', id, 'Crie um caso, justifique em "semTeste" ou abra pergunta.'),
      ),
    ...plan.casos
      .filter(({ regra }) => !known.has(regra) && !Object.hasOwn(INVARIANTS, regra))
      .map(({ id, regra }) =>
        blocker(
          'regra-desconhecida',
          id,
          `A regra ${regra} não está no plano nem no catálogo INV-.`,
        ),
      ),
  ]
}

function testIssues(plan: Plan, tests: DeclaredTest[]) {
  const written = new Set(tests.map(({ id }) => id))
  const planned = new Set(plan.casos.map(({ id }) => id))
  const missing = plan.casos.filter(({ id }) => !written.has(id)).map(({ id }) => id)
  return [
    ...(missing.length ? [blocker('caso-sem-teste', missing.join(', '), UNSEEN_TEST)] : []),
    ...tests
      .filter(({ id }) => !planned.has(id))
      .map(({ id, file }) =>
        blocker('teste-sem-caso', `${file} [${id}]`, 'Registre o caso em "casos" com sua regra.'),
      ),
    ...tests
      .filter(({ excluded }) => excluded)
      .map(({ id, file }) =>
        blocker('teste-ignorado', `${file} [${id}]`, 'Remova skip ou fixme. Defeito vai no plano.'),
      ),
  ]
}

/** Expected values in a table row are out of reach of the check on invariant expectations. */
function tableIssues(plan: Plan, tests: DeclaredTest[]) {
  const table = new Set(tests.filter(({ data }) => data).map(({ id }) => id))
  return plan.casos
    .filter(({ id, regra }) => Object.hasOwn(INVARIANTS, regra) && table.has(id))
    .map(({ id }) =>
      blocker('invariante-em-tabela', id, 'Caso com regra INV- tem teste próprio, fora de tabela.'),
    )
}

/** Invariants never justify a concrete number, message, limit or permission. */
function invariantIssues(plan: Plan) {
  const byInvariant = plan.casos.filter(({ regra }) => Object.hasOwn(INVARIANTS, regra))
  const kinds = byInvariant.filter(({ tipo }) => tipo === 'limite' || tipo === 'permissao')
  const defects = plan.defeitos.filter(
    ({ casos, esperado }) =>
      /\d|["“”']/.test(esperado) && byInvariant.some(({ id }) => casos.includes(id)),
  )
  const message = 'Limite, permissão, número e mensagem exigem regra com fonte.'
  return [
    ...kinds.map(({ id }) => blocker('invariante-insuficiente', id, message)),
    ...defects.map(({ id }) => blocker('invariante-insuficiente', id, message)),
  ]
}

function defectIssues(plan: Plan) {
  const planned = new Set(plan.casos.map(({ id }) => id))
  return plan.defeitos
    .filter(({ casos }) => !casos.length || casos.some((id) => !planned.has(id)))
    .map(({ id }) =>
      blocker('defeito-sem-caso', id, 'Ligue o defeito a casos existentes em "casos".'),
    )
}

/** A test that depends on an unanswered question asserts a rule nobody approved. */
function questionIssues(plan: Plan) {
  return plan.perguntas
    .filter(({ casosQueMudam }) => casosQueMudam.length)
    .map(({ id, casosQueMudam }) =>
      blocker(
        'pergunta-suposta',
        id,
        `Troque os dados ou apague ${casosQueMudam.join(', ')}: o teste supõe uma resposta. ` +
          'Ele precisa passar com qualquer resposta possível.',
      ),
    )
}

function failureIssues(plan: Plan) {
  if (!plan.casos.length || plan.casos.some(({ regra }) => regra === 'INV-ERRO')) return []
  return [
    alert(
      'sem-caso-de-falha',
      'tools/plano.json',
      'Nenhum caso confere a tela quando o servidor falha ao carregar ou gravar (INV-ERRO).',
    ),
  ]
}

/** Keep the plan and the written tests in one-to-one correspondence. */
export function checkCases(plan: Plan, tests: DeclaredTest[]): Issue[] {
  const critical = plan.casos.some(({ risco }) => risco === 'critico')
  return [
    ...identities(plan, tests),
    ...ruleIssues(plan),
    ...testIssues(plan, tests),
    ...tableIssues(plan, tests),
    ...invariantIssues(plan),
    ...defectIssues(plan),
    ...questionIssues(plan),
    ...failureIssues(plan),
    ...(critical
      ? []
      : [
          blocker(
            'caso-critico-ausente',
            'tools/plano.json',
            'Marque como "critico" o que não pode falhar.',
          ),
        ]),
  ]
}
