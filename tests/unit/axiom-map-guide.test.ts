import assert from 'node:assert/strict'
import { test } from 'node:test'

import { guideFor } from '../../src/modules/axiom/coverage/case-guide.js'
import type { Area } from '../../src/modules/axiom/coverage/model.js'
import {
  definedCase,
  ruleOf,
  type Statement,
  unplacedArea,
} from '../../src/modules/axiom/coverage/rule-cases.js'

const screen: Area = {
  ...{ id: 'a', layer: 'frontend', module: 'Escola', name: 'Oficinas', detail: '/oficinas' },
  ...{ path: '/oficinas', file: 'demo:index.html' },
}
const post: Area = { ...screen, layer: 'backend', detail: 'POST /oficinas', method: 'POST' }
const stepsOf = (rule: string, area = screen) => guideFor(area, rule).steps.join('\n')

/** Each rule with what its steps must say. */
function check(entries: readonly (readonly [string, ...RegExp[]])[]) {
  for (const [rule, ...expected] of entries)
    for (const pattern of expected) assert.match(stepsOf(rule), pattern, rule)
}

test('a limit gives its own value and the one next to it', () => {
  check([
    ['O apelido deve ter no máximo 12 letras.', /com 12 letras\. .*ainda cabe/, /com 13, /],
    ['A turma não pode ter mais de 30 pessoas.', /com 30 pessoas\. .*não entra/, /com 31, /],
    ['A foto exige pelo menos 3 dias de prazo.', /com 3 dias\. .*ainda cabe/, /com 2, /],
    ['Cada mesa recebe pelo menos um monitor.', /com um monitor/, /com nenhum, /],
    ['A senha tem de 6 a 10 dígitos.', /primeiro 6, depois 10/, /com 5 e depois com 11, /],
    ['Inscrições até 31/12/2026.', /com 31\/12\/2026/, /o dia seguinte a 31\/12\/2026/],
  ])
  const twice = stepsOf('Mostrar até 5 fotos por ficha e no mínimo 2 fotos.')
  for (const value of ['5 fotos', '6', '2 fotos', '1']) assert.ok(twice.includes(`com ${value}`))
})

test('a value with fractions is never calculated', () => {
  check([
    ['O aluguel é igual ou superior a R$ 1.500,00.', /ainda cabe/, /logo abaixo de R\$ 1\.500,00/],
    ['O desconto máximo é 15%.', /um valor logo acima de 15%/],
    ['Barcos acima de 5 kg pagam taxa.', /com 5 kg\. .*ainda não entra/, /logo acima de 5 kg/],
  ])
  assert.doesNotMatch(stepsOf('O desconto máximo é 15%.'), /16/)
})

test('what the rule leaves open is said and not decided', () => {
  const open = /não diz se as pontas entram/
  assert.match(stepsOf('A senha tem entre 6 e 10 dígitos.'), open)
  assert.doesNotMatch(stepsOf('A senha tem entre 6 e 10 dígitos, inclusive.'), open)
  assert.match(stepsOf('O código deve ter 8 dígitos.'), /não diz se aceita mais ou menos/)
  assert.match(stepsOf('O total é a soma das diárias.'), /não fala de arredondamento/)
  assert.match(stepsOf('Toda vaga deve respeitar essa ordem.'), /cita “essa ordem”/)
})

test('words that look like a limit are not one', () => {
  for (const rule of [
    'A ficha fica fechada até um gerente aprovar.',
    'O nível passa de 2 para 3 depois da prova.',
    'O curso de 2026 permanece visível.',
  ])
    assert.doesNotMatch(stepsOf(rule), /esse valor|o valor sai|ponta/i, rule)
})

test('dates are relative to the day of the test or to the other date', () => {
  check([
    ['A data da vacina não pode ser futura.', /ontem, hoje e amanhã/],
    ['A data final não pode ser anterior à data inicial.', /um dia antes.*o mesmo dia.*depois/],
  ])
  assert.doesNotMatch(stepsOf('A data da vacina não pode ser futura.'), /\d{2}\/\d{2}/)
})

test('each kind of rule has its own way to be checked', () => {
  check([
    ['A multa é 2% do valor da diária.', /Faça a conta da regra fora do sistema/],
    ['O motivo é obrigatório.', /menos o que a regra pede em “O motivo é obrigatório”/],
    ['O telefone não é obrigatório.', /deixe de fora só o que a regra dispensa/],
    ['O crachá deve ser único por aluno.', /conte quantos registros/],
    ['A cota não pode ficar negativa.', /exatamente o disponível/],
    ['Ao devolver o livro, o estoque aumenta.', /“Ao devolver o livro”/, /antes e depois/],
    ['Somente o tutor pode encerrar a aula.', /atenda a “Somente o tutor/],
    ['Ao remarcar, o tutor permanece o mesmo.', /tudo o que a regra manda ficar igual/],
    ['A sala não aceita troca.', /a tentativa teve efeito/],
    ['Depois da vistoria, o barco passa para liberado.', /compare o estado novo/],
    ['Se a chuva começar, o mural mostra um aviso.', /cumpra “Se a chuva começar”/],
    ['A sala não aceita troca, exceto em emergência.', /exceção da regra: “exceto em emerg/],
  ])
  assert.doesNotMatch(stepsOf('O telefone não é obrigatório.'), /exigência/)
  assert.doesNotMatch(stepsOf('O diário é salvo ao sair.'), /exceção/)
})

test('two amounts are separated to show which one was checked', () => {
  const rule = 'Cada grupo deve respeitar a capacidade da sala e a cota do curso.'
  assert.match(stepsOf(rule), /“capacidade” menor que “cota” e outra ao contrário/)
  assert.doesNotMatch(stepsOf('A turma não pode exceder a capacidade.'), /ao contrário/)
})

test('a rule without signs is presented as a draft', () => {
  const draft = /Roteiro sugerido, a detalhar/
  assert.match(stepsOf('O mural mostra a agenda da semana.'), draft)
  assert.doesNotMatch(stepsOf('O apelido deve ter no máximo 12 letras.'), draft)
})

test('the subject is copied only when the sentence names one', () => {
  assert.match(stepsOf('A senha tem 8 dígitos.'), /chama de “senha”/)
  for (const rule of [
    'O sistema deve avisar.',
    'Somente o tutor pode sair.',
    'Se chover, é adiado.',
  ])
    assert.doesNotMatch(stepsOf(rule), /chama de/, rule)
})

test('steps speak about a request in the API and about a screen in the frontend', () => {
  const rule = 'O apelido deve ter no máximo 12 letras.'
  assert.match(stepsOf(rule), /^Abra Oficinas \(\/oficinas\)[^]*Recarregue a tela/)
  const api = stepsOf(rule, post)
  assert.match(api, /^Prepare um pedido válido para POST \/oficinas[^]*Consulte o registro/)
  assert.doesNotMatch(api, /tela|Faça a ação/)
  assert.match(stepsOf(rule, { ...post, method: 'GET' }), /Leia os campos da resposta/)
  for (const area of [undefined, unplacedArea])
    assert.match(guideFor(area, rule).steps[0] ?? '', /^Escolha onde a regra acontece/)
})

test('no number appears without being in the rule or next to one', () => {
  for (const rule of [
    'O motivo é obrigatório.',
    'A sala não aceita troca.',
    'O mural abre cedo.',
  ]) {
    const { why, steps } = guideFor(screen, rule)
    assert.doesNotMatch([why, ...steps].join(' '), /\d/, rule)
  }
})

test('a scenario keeps its steps and the expected result is still the rule', () => {
  const text = 'O apelido deve ter no máximo 12 letras.'
  const plain: Statement = {
    ...{ text, file: 'demo:guia.md', title: 'guia.md', line: 2, section: '', origin: 'document' },
  }
  const item = definedCase(screen, ruleOf(plain), plain)
  assert.deepEqual([item.expected, item.input, item.state], [text, '', 'defined'])
  assert.deepEqual({ why: item.why, steps: item.steps }, guideFor(screen, text))
  const scenario = { ...plain, steps: ['Dado um apelido', 'Quando salvo'], expected: 'Aviso.' }
  assert.deepEqual(definedCase(screen, ruleOf(scenario), scenario).steps, [
    'Abra Oficinas (/oficinas).',
    ...scenario.steps,
  ])
})

test('a pair of filters gets a control for each partial match', () => {
  const rule = 'Ao filtrar por Turma e Turno, a tela mostra as vagas só dessa seleção.'
  const steps = stepsOf(rule)
  assert.match(steps, /apenas o campo Turma/)
  assert.match(steps, /apenas o campo Turno/)
  assert.match(steps, /dois filtros juntos/)
  assert.doesNotMatch(stepsOf(rule, post), /campo Turma/)
})
