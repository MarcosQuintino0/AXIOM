import assert from 'node:assert/strict'
import test from 'node:test'

import { routeRequest } from '../../src/cli/product/route.js'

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
