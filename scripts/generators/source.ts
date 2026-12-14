import type { ComponentKind, Files } from './types.js'
import { draftMarker as marker } from './types.js'

type SourceKind = Exclude<ComponentKind, 'skill'>

const directories = {
  tool: 'tools',
  module: 'modules',
  integration: 'context/integrations',
}
const responsibilities = {
  tool: 'Receba dados explícitos e produza uma observação reutilizável. Documente efeitos e dependências para cadastrar a ferramenta.',
  module:
    'Mantenha a regra funcional independente da CLI. Passe a ela as observações necessárias e registre quais decisões são de sua responsabilidade.',
  integration:
    'Receba dados do provedor por um adaptador injetado. Teste com uma resposta sintética e trate ausência de dados, indisponibilidade e limites de uso.',
}

function sourceCode(identifier: string) {
  return `
 export interface ${identifier}Input {
  product: string
  task: string
 }

 export type ${identifier}Result =
   | {status:'blocked'; reason:string}
   | {status:'completed'; product:string; evidence:string[]}

 function parseInput(value:unknown):${identifier}Input {
   if(typeof value!=='object'||value===null||Array.isArray(value)||
      !('product' in value)||typeof value.product!=='string'||!value.product.trim()||
      !('task' in value)||typeof value.task!=='string'||!value.task.trim()){
     throw new TypeError('Expected product and task')
   }
   return {product:value.product.trim(),task:value.task.trim()}
 }

 /** Preserve the product boundary and require an explicit task before doing any work. */
 export function run${identifier}(value:unknown):${identifier}Result {
   parseInput(value)
   return {status:'blocked',reason:'${marker}'}
 }
 `
}

function sourceTest(identifier: string, path: string) {
  return `
 import assert from 'node:assert/strict'
 import test from 'node:test'

 import { run${identifier} } from '../../${path}.js'

 test('${identifier} rejects missing task and product information',()=>{
   for(const value of [null,{}, {task:'Assess'}, {product:'billing',task:' '}]) {
     assert.throws(()=>run${identifier}(value),TypeError)
   }
 })

 test('${identifier} must deliver evidence for the requested product before integration',()=>{
   const result = run${identifier}({product:'billing',task:'Check the synthetic receipt'})
   if (result.status==='blocked') assert.fail(result.reason)
   assert.equal(result.product,'billing')
   assert.ok(result.evidence.some(item=>item.trim().length>0))
 })
 `
}

/** Keep contracts beside their implementation until shared consumers need a common contract. */
export function codeFiles(kind: SourceKind, name: string): Files {
  const identifier = name
    .split('-')
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join('')
  const path = 'src/' + directories[kind] + '/' + name
  const testGroup = kind === 'integration' ? 'integration' : 'unit'
  const testPath = 'tests/' + testGroup + '/' + kind + '-' + name + '.test.ts'
  return {
    [path + '.ts']: sourceCode(identifier),
    [testPath]: sourceTest(identifier, path),
    ['docs/engenharia/componentes/' + kind + '/' + name + '.md']: `
# ${name}

Rascunho interno do QA Intelligence. ${responsibilities[kind]}

## Contrato inicial

A entrada de run${identifier} exige produto e tarefa. Substitua o exemplo pela regra concreta em [implementação](../../../../${path}.ts) e identifique os consumidores antes de expor a função. Uma execução concluída precisa vincular a evidência ao produto informado.

## Verificação

O [teste](../../../../${testPath}) cobre a ausência de dados e exige uma observação para a tarefa sintética. Especifique também um contraexemplo que mude a decisão. Mantenha o componente bloqueado até implementar o comportamento e verificar a saída.

`,
  }
}
