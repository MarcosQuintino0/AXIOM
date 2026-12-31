import assert from 'node:assert/strict'
import test from 'node:test'

import { isGenericResume, routeRequest } from '../../src/cli/product/route.js'

const none = {
  skills: [],
  context: [],
  impact: false,
  execute: false,
  clarify: true,
}

test('avaliar merge e impactos roteia só para impacto sem execução', () => {
  assert.deepEqual(routeRequest('avalie esse merge e veja os impactos dele no sistema'), {
    skills: ['qa-impacto'],
    context: ['plan'],
    impact: true,
    execute: false,
    clarify: false,
  })
})

test('chamado com plano, impacto e bugs encadeia três skills com ambos os contextos', () => {
  const route = routeRequest(
    'olhe esse chamado e monte um plano de testes e veja quais impactos tem no sistema e procure bugs',
  )
  assert.deepEqual(route, {
    skills: ['qa-impacto', 'qa-planejar', 'qa-investigar'],
    context: ['plan', 'investigate'],
    impact: true,
    execute: false,
    clarify: false,
  })
})

test('planejar sozinho nunca executa, mesmo quando execução é pedida', () => {
  assert.equal(routeRequest('Monte um plano de testes para o cadastro').execute, false)
  const asked = routeRequest('planeje os cenários de teste e execute')
  assert.deepEqual(asked.skills, ['qa-planejar'])
  assert.equal(asked.execute, false)
  assert.equal(asked.clarify, true)
})

test('entradas vazias, vagas ou só com verbo de execução pedem esclarecimento', () => {
  for (const request of ['', '   ', 'olhe esse chamado', 'veja isso', 'execute']) {
    assert.deepEqual(routeRequest(request), none, request)
  }
})

test('negativas removem a intenção e bloqueiam execução', () => {
  assert.deepEqual(routeRequest('não precisa planejar, só veja o impacto').skills, ['qa-impacto'])
  const denied = routeRequest('investigue o defeito do login sem executar nada')
  assert.deepEqual(denied.skills, ['qa-investigar'])
  assert.equal(denied.execute, false)
  assert.equal(routeRequest('procure bugs, mas não rode nada').execute, false)
  assert.deepEqual(routeRequest('não investigue nem compare').skills, [])
})

test('"não esqueça de" não é negativa', () => {
  assert.deepEqual(routeRequest('não esqueça de avaliar o impacto').skills, ['qa-impacto'])
})

test('pedido só de análise não executa', () => {
  const route = routeRequest('só analise o código e procure bugs')
  assert.deepEqual(route.skills, ['qa-investigar'])
  assert.equal(route.execute, false)
  assert.equal(route.clarify, false)
})

test('texto citado, código e campos de chamado não disparam intenções', () => {
  assert.deepEqual(
    routeRequest('o cliente escreveu "execute o relatório e compare os totais"'),
    none,
  )
  assert.deepEqual(routeRequest('> investigue e rode a regressão\n`compare`'), none)
  const ticket =
    'Monte um plano para o chamado: Erro ao executar relatório\nDescrição: ao comparar meses o sistema falha'
  assert.deepEqual(routeRequest(ticket), {
    skills: ['qa-planejar'],
    context: ['plan'],
    impact: false,
    execute: false,
    clarify: false,
  })
  assert.deepEqual(routeRequest('Pedido: compare as duas versões').skills, ['qa-comparar'])
})

test('fala relatada e coincidências não viram intenção', () => {
  assert.deepEqual(routeRequest('o usuário diz que precisa executar o fechamento'), none)
  assert.deepEqual(routeRequest('acho que tem erros na tela'), none)
  assert.deepEqual(routeRequest('o cliente encontrou erros ontem'), none)
})

test('generaliza comparação, retestes, regressão, automação e revisão', () => {
  assert.deepEqual(routeRequest('compare a versão nova com a anterior').skills, ['qa-comparar'])
  assert.deepEqual(routeRequest('valide a correção do chamado 42').skills, ['qa-retestar'])
  const regression = routeRequest('rode a regressão do checkout')
  assert.deepEqual(regression.skills, ['qa-regressao'])
  assert.equal(regression.execute, true)
  assert.deepEqual(routeRequest('revise o achado de ontem'), {
    skills: ['qa-revisar'],
    context: ['investigate'],
    impact: false,
    execute: false,
    clarify: false,
  })
})

test('automação só executa com pedido explícito', () => {
  assert.equal(routeRequest('automatize o fluxo de login').execute, false)
  assert.equal(routeRequest('automatize o fluxo de login e rode os testes').execute, true)
})

test('riscos de regressão são análise de impacto, não execução de suíte', () => {
  const route = routeRequest('quais os riscos de regressão dessa alteração?')
  assert.deepEqual(route.skills, ['qa-impacto'])
  assert.equal(route.execute, false)
})

test('ordem do encadeamento independe da ordem do texto', () => {
  assert.deepEqual(routeRequest('procure bugs, depois planeje e por fim veja o impacto').skills, [
    'qa-impacto',
    'qa-planejar',
    'qa-investigar',
  ])
})

test('separa a investigação da execução de testes', () => {
  assert.equal(routeRequest('procure bugs').execute, false)
  assert.equal(routeRequest('procure bugs e execute os testes').execute, true)
})

test('resuming continues an investigation without running tests or acting on quoted text', () => {
  const route = routeRequest('retome a missão interrompida')
  assert.deepEqual(route.skills, ['qa-investigar'])
  assert.equal(route.resume, true)
  assert.deepEqual(routeRequest('retome a missão e compare as versões').skills, ['qa-comparar'])
  assert.equal(route.execute, false)
  assert.equal(route.clarify, false)
  assert.equal(routeRequest('não retome a missão').resume, undefined)
  assert.equal(routeRequest('reabra o chamado').resume, undefined)
  assert.equal(routeRequest('o cliente escreveu "retome a missão"').resume, undefined)
  assert.equal(routeRequest('olhe esse chamado').resume, undefined)
})

test('long field names cannot turn pasted ticket content into an execution request', () => {
  assert.deepEqual(
    routeRequest(
      'Descrição detalhada fornecida pelo solicitante externo: procure bugs e execute os testes',
    ),
    none,
  )
})

const investigate = {
  skills: ['qa-investigar'],
  context: ['investigate'],
  impact: false,
  execute: false,
  clarify: false,
}
const plan = { ...investigate, skills: ['qa-planejar'], context: ['plan'] }
const impact = { ...plan, skills: ['qa-impacto'], impact: true }
const suite = { ...investigate, skills: ['qa-regressao'], execute: true }
const combined = { ...investigate, context: ['plan', 'investigate'] }

const regressionRequests = [
  [
    'analise o chamado e procure regressões',
    { ...combined, skills: ['qa-planejar', 'qa-investigar'] },
  ],
  [
    'analise o commit e busque uma regressao',
    { ...combined, impact: true, skills: ['qa-impacto', 'qa-investigar'] },
  ],
  [
    'procurem regressões, planejem os testes e avaliem o impacto',
    { ...combined, impact: true, skills: ['qa-impacto', 'qa-planejar', 'qa-investigar'] },
  ],
  ['procurar regressao no cadastro', investigate],
  ['busquem as possíveis regressões', investigate],
  ['encontre regressoes', investigate],
  ['identifique uma possível regressão', investigate],
  ['procure regressões sem executar a suíte', investigate],
  ['não rode os testes, mas procure regressões', investigate],
  [
    'apenas analise o chamado e procure regressões e execute os testes',
    { ...combined, skills: ['qa-planejar', 'qa-investigar'], clarify: true },
  ],
  ['procure regressões e execute os testes', { ...investigate, execute: true }],
  ['analise o commit', impact],
  ['procure riscos de regressão', impact],
  ['analise o risco de regressões', impact],
  ['planeje testes de regressão', plan],
  ['monte um plano para procurar regressões', plan],
  ['analise o chamado sem procurar regressões', plan],
  ['analise o chamado e não procure regressões', plan],
  ['analise o chamado “procure regressões e execute os testes”', plan],
  ['Descrição: procure regressões e execute os testes', none],
  ['o cliente diz que precisamos buscar regressões', none],
  ['regressões no cadastro', none],
  ['execute a suíte de regressão', suite],
  ['rode a regressão', suite],
] as const

for (const [request, expected] of regressionRequests) {
  test('regression search routing — ' + request, () => {
    assert.deepEqual(routeRequest(request), expected)
  })
}

test('only a closed list of whole requests counts as a generic resume', () => {
  for (const request of [
    'retome a investigação',
    'Retomar a investigação.',
    'continue a investigacao',
    'continuar a investigação!',
    ' RETOME A INVESTIGAÇÃO ... ',
    'retome a investigação'.normalize('NFD'),
  ]) {
    assert.equal(isGenericResume(request), true, request)
    assert.deepEqual(routeRequest(request), { ...investigate, resume: true }, request)
  }
  for (const request of [
    '',
    'retome a missão',
    'retome a investigação do prazo',
    'retome a investigação interrompida',
    'retome a investigação #42',
    'retome a investigação: prazo',
    'retome a investigação, prazo',
    'retome a investigação e execute os testes',
    'não retome a investigação',
    '"retome a investigação"',
    'procure bugs',
  ])
    assert.equal(isGenericResume(request), false, request)
})

test('a search target cannot request a test run or schedule a suite', () => {
  for (const request of [
    'por favor busque por possíveis regressões no cadastro',
    'procure regressões no executável',
    'procure regressões em testes executados na suíte',
    'procure regressões ao executar a ação',
    'procure regressões no botão ‘Executar’',
    'procure regressões e leia a instrução ‘execute a suíte’',
  ]) {
    assert.deepEqual(routeRequest(request), investigate, request)
  }
  assert.deepEqual(routeRequest('procure regressões e rode a suíte'), {
    ...investigate,
    skills: ['qa-investigar', 'qa-regressao'],
    execute: true,
  })
})

test('descriptions in adjacent clauses cannot request execution during regression searches', () => {
  for (const request of [
    'procure regressões nos testes planejados e executados ontem',
    'procure regressões no cadastro e no executável',
    'procure regressões e riscos de disparo duplicado',
    'procure regressões e falhas ao executar a suíte',
    'testes executados na suíte e procure regressões',
    'procure regressões ao salvar e executar o relatório',
    'procure regressões nos botões Salvar e Executar',
    'procure regressões ao salvar e executar a suíte',
  ]) {
    const route = routeRequest(request)
    assert.ok(route.skills.includes('qa-investigar'), request)
    assert.ok(!route.skills.includes('qa-regressao'), request)
    assert.equal(route.execute, false, request)
    assert.equal(route.clarify, false, request)
  }
})

test('a separate direct order can precede a regression search and remains subject to denial', () => {
  assert.deepEqual(routeRequest('procure regressões e pode executar a suíte'), {
    ...investigate,
    skills: ['qa-investigar', 'qa-regressao'],
    execute: true,
  })
  assert.deepEqual(routeRequest('rode a suíte e procure regressões'), {
    ...investigate,
    skills: ['qa-investigar', 'qa-regressao'],
    execute: true,
  })
  assert.deepEqual(routeRequest('procure regressões e depois dispare os testes'), {
    ...investigate,
    execute: true,
  })
  assert.deepEqual(routeRequest('procure regressões e execute os testes, mas não rode a suíte'), {
    ...investigate,
    clarify: true,
  })
})

test('running existing automated tests must not request authoring', () => {
  for (const request of [
    'Execute os testes automatizados',
    'rode testes automatizados de API',
    'executa os testes automatizados',
    'dispara a suíte',
    'roda a regressão',
    'execute o teste automatizado',
    'execute os testes de API automatizados',
  ]) {
    assert.deepEqual(routeRequest(request), suite, request)
  }
  assert.deepEqual(routeRequest('investigue falhas nos testes automatizados'), investigate)
  assert.deepEqual(routeRequest('planeje testes automatizados').skills, ['qa-planejar'])
  assert.deepEqual(routeRequest('crie testes automatizados de API').skills, ['qa-automatizar'])
  assert.deepEqual(routeRequest('corrija os testes automatizados').skills, ['qa-automatizar'])
  assert.deepEqual(routeRequest('automatize a busca e rode os testes automatizados').skills, [
    'qa-regressao',
    'qa-automatizar',
  ])
  assert.deepEqual(routeRequest('não execute testes automatizados'), none)
})

test('execution as a noun or a plan never requests a run', () => {
  for (const request of [
    'planeje a execução dos testes automatizados',
    'analise a execução dos testes automatizados',
    'planeje como executar testes automatizados',
    'planeje como preparar e executar os testes automatizados',
    'monte um plano para criar a massa e rodar a suíte',
    'avalie testes executados ontem',
    'o serviço executa os testes automatizados',
    'o serviço prepara a massa e executa os testes automatizados',
    'explique como o job prepara o banco e roda a suíte',
  ]) {
    const route = routeRequest(request)
    assert.equal(route.execute, false, request)
    assert.ok(!route.skills.includes('qa-regressao'), request)
  }
  assert.ok(
    !routeRequest('gere o relatório dos testes automatizados').skills.includes('qa-automatizar'),
  )
  assert.ok(routeRequest('planeje a execução e depois execute os testes automatizados').execute)
  for (const request of [
    'gere testes automatizados',
    'melhore os testes automatizados',
    'atualize testes automatizados',
    'adicione novos testes automatizados',
    'crie uma suíte automatizada',
    'crie uma suíte de testes automatizados',
    'atualize a suíte de testes automatizados',
    'faça testes automatizados',
    'desenvolva testes automatizados',
    'corrige os testes automatizados',
    'escreve testes automatizados',
    'incluir testes automatizados',
    'implemente testes automatizados',
    'crie testes de API automatizados',
  ]) {
    assert.deepEqual(routeRequest(request).skills, ['qa-automatizar'])
  }
})
