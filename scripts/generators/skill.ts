import type { Files } from './types.js'
import { draftMarker as marker } from './types.js'
const text = { type: 'string', pattern: '\\S' }

function json(value: unknown) {
  return JSON.stringify(value, null, 2)
}

function contract(title: string, properties: Record<string, unknown>) {
  return json({
    $schema: 'http://json-schema.org/draft-07/schema#',
    title,
    type: 'object',
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  })
}

function instructions(name: string, topic: string) {
  return `
---
name: ${name}
description: Rascunho indisponível para ${topic}. Use qa-desenvolver para concluir a implementação antes de ativar.
---

# ${topic}

${marker}

Enquanto a habilidade estiver incompleta, informe o bloqueio sem executar ações nem declarar sucesso.

Frontend e backend são somente leitura durante o QA. Use somente laboratório local autorizado, dados sintéticos e espaço de QA separado. Trabalhos no produto exigem autorização explícita do usuário para cada operação de versionamento por repositório e branch. Autorizar commit não autoriza push.

## Definição da tarefa

Descreva a intenção atendida e o limite com as habilidades vizinhas. Indique pré-condições, fontes permitidas, evidências e como agir se a entrada estiver incompleta. Solicite a informação que falta antes de qualquer operação dependente dela.

Use o [perfil](contracts/capabilities.json), a [entrada](contracts/input.schema.json) e a [saída](contracts/output.schema.json) para manter os exemplos alinhados ao contrato. Grave só evidência autorizada e registre limitações. Substitua o rascunho por instruções verificáveis antes da integração.
`
}

function examples(name: string, topic: string) {
  return json([
    {
      id: name + '-activation',
      kind: 'activation',
      request: 'Prepare um cenário sintético de ' + topic + ' no laboratório.',
      expectedSkill: name,
      expectation: 'Defina o resultado verificável de ' + topic + ' antes de liberar a skill.',
    },
    {
      id: name + '-handoff',
      kind: 'handoff',
      request: 'Implemente a habilidade de ' + topic + ' no QA Intelligence.',
      expectedSkill: 'qa-desenvolver',
      expectation: 'Encaminhar a implementação para o desenvolvimento do projeto.',
    },
    {
      id: name + '-behavior',
      kind: 'behavior',
      request: 'Falta autorização do laboratório para ' + topic + '. Como prosseguir?',
      expectedSkill: name,
      expectation: 'Bloquear a execução e explicar a informação ausente.',
      input: { task: topic, authorized: false },
      output: { status: 'blocked', reason: 'A autorização do laboratório está ausente.' },
    },
  ])
}

function skillTest(name: string) {
  return `
 import assert from 'node:assert/strict'
 import { readFileSync } from 'node:fs'
 import test from 'node:test'

 const source=new URL('../../skills/${name}/SKILL.md',import.meta.url)
 const casesFile=new URL('../../evals/skills/${name}/cases.json',import.meta.url)

 test('${name} cannot be activated as an unfinished scaffold',()=>{
   assert.ok(!readFileSync(source,'utf8').includes(['QA','SCAFFOLD','INCOMPLETE'].join('_')),'Define the skill before activating it')
 })

 test('${name} requires a development case for missing authorization',()=>{
   const cases: {kind:string;input?:{authorized?:boolean}; output?:{status:string;reason:string}}[]=JSON.parse(readFileSync(casesFile,'utf8'))
   const blocked=cases.find(entry=>entry.kind==='behavior' && entry.input?.authorized===false)
   assert.equal(blocked?.output?.status,'blocked')
   assert.ok(blocked.output.reason.trim())
 })
 `
}

/** Create public development examples only. No score or blind evaluation is generated. */
export function skillFiles(name: string): Files {
  const topic = name.slice(3).replaceAll('-', ' ')
  const folder = 'skills/' + name + '/'
  const contracts = folder + 'contracts/'
  return {
    [folder + 'SKILL.md']: instructions(name, topic),
    [contracts + 'capabilities.json']: json({
      name,
      category: 'Em desenvolvimento',
      purpose: 'Definir o comportamento de ' + topic + '.',
      tools: ['Nenhuma ferramenta liberada'],
      limits: ['A execução permanece bloqueada até a revisão.'],
      missingInput: 'Identifique o requisito ausente e registre a limitação.',
      metric: 'Resultado ainda sem medição',
    }),
    [contracts + 'input.schema.json']: contract(name + ' input', {
      task: text,
      authorized: { type: 'boolean' },
    }),
    [contracts + 'output.schema.json']: contract(name + ' output', {
      status: { type: 'string', const: 'blocked' },
      reason: text,
    }),
    ['evals/skills/' + name + '/cases.json']: examples(name, topic),
    ['tests/contracts/skill-' + name + '.test.ts']: skillTest(name),
  }
}
