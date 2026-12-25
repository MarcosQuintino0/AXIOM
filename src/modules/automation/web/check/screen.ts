import ts from 'typescript'

import type { Plan } from '../plan.js'
import type { DeclaredTest } from './cases.js'
import { descendants } from './conditions.js'
import { alert, blocker, type Issue } from './model.js'

interface SuiteFile {
  file: string
  text: string
}

const SCREEN = new Set(['page', 'context', 'browser'])

/** The kit's cleanup asks for the page only to run before it closes. */
const NO_SCREEN = new Set(['request', 'limpeza', 'playwright', 'browserName', 'baseURL'])

const FORBIDDEN_HELP =
  'O teste de permissão só usa a API, e a tela pode oferecer a ação a quem não pode sem ninguém perceber. ' +
  'Entre com o perfil, abra a tela onde a ação fica e confira ali. A chamada direta à API pode completar o teste, não substituir a tela.'

const API_HELP =
  'O teste não abre nenhuma tela. Faça pela tela o que a pessoa faria ou leve o caso à suíte de API, com o motivo em "semTeste".'

/** `page.request` is the API again: a test that asks for `page` only for it opens no screen. */
function onlyCallsApi(callback: ts.SignatureDeclaration, item: ts.BindingElement) {
  if ((item.propertyName ?? item.name).getText() !== 'page') return false
  return descendants(callback)
    .filter((node) => ts.isIdentifier(node) && node.text === item.name.getText())
    .filter((node) => node.parent !== item)
    .every(({ parent }) => ts.isPropertyAccessExpression(parent) && parent.name.text === 'request')
}

/** Names that a test or a fixture asks for in `({ page, limpeza }) =>`. */
function requested(callback: ts.SignatureDeclaration) {
  const name = callback.parameters[0]?.name
  if (!name || !ts.isObjectBindingPattern(name)) return []
  return name.elements
    .filter((item) => !onlyCallsApi(callback, item))
    .map((item) => (item.propertyName ?? item.name).getText())
}

/** The function of `nome: async ({ page }, usar) => …`, alone or in `[função, { auto: true }]`. */
function fixtureBody(item: ts.ObjectLiteralElementLike) {
  if (ts.isMethodDeclaration(item)) return item
  if (!ts.isPropertyAssignment(item)) return undefined
  const value = ts.isArrayLiteralExpression(item.initializer)
    ? item.initializer.elements[0]
    : item.initializer
  return value && ts.isFunctionLike(value) ? value : undefined
}

function fixtures(sources: ts.SourceFile[]) {
  const objects = sources
    .flatMap(descendants)
    .filter(ts.isCallExpression)
    .filter(({ expression }) => /\.extend$/.test(expression.getText()))
    .flatMap((call) => call.arguments.filter(ts.isObjectLiteralExpression))
  return new Map(
    objects.flatMap(({ properties }) =>
      properties.flatMap((item) => {
        const body = fixtureBody(item)
        return item.name && body ? [[item.name.getText(), requested(body)] as const] : []
      }),
    ),
  )
}

/** A fixture that cannot be read here counts as a screen: the doubt never stops a delivery. */
function usesScreen(name: string, known: Map<string, string[]>, seen: string[] = []): boolean {
  if (SCREEN.has(name)) return true
  if (NO_SCREEN.has(name) || seen.includes(name)) return false
  const needs = known.get(name)
  return !needs || needs.some((need) => usesScreen(need, known, [...seen, name]))
}

const callsTo = (source: ts.SourceFile, name: string) =>
  descendants(source)
    .filter(ts.isCallExpression)
    .filter(({ expression }) => expression.getText() === name)

function opensScreen(call: ts.CallExpression, known: Map<string, string[]>) {
  const body = call.arguments.at(-1)
  if (!body || !ts.isFunctionLike(body)) return true
  return requested(body).some((name) => usesScreen(name, known))
}

/** A screen suite proves what the person sees. Only the API, a screen defect goes unnoticed. */
export function checkScreen(plan: Plan, tests: DeclaredTest[], files: SuiteFile[]): Issue[] {
  const sources = files.map(({ file, text }) =>
    ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true),
  )
  const known = fixtures(sources)
  const permissions = new Set(
    plan.casos.filter(({ tipo }) => tipo === 'permissao').map(({ id }) => id),
  )
  return sources
    .filter(({ fileName }) => fileName.endsWith('.spec.ts'))
    .filter(
      (source) => !callsTo(source, 'test.beforeEach').some((call) => opensScreen(call, known)),
    )
    .flatMap((source) =>
      callsTo(source, 'test')
        .filter((call) => !opensScreen(call, known))
        .map((call) => {
          const line = source.getLineAndCharacterOfPosition(call.getStart()).line + 1
          // A test inside a list stands for every case of that list.
          const ids = tests
            .filter((item) => item.file === source.fileName && item.line === line)
            .map(({ id }) => id)
          const where = `${source.fileName}:${line} ${ids.join(', ')}`.trim()
          return ids.some((id) => permissions.has(id))
            ? blocker('permissao-sem-tela', where, FORBIDDEN_HELP)
            : alert('teste-sem-tela', where, API_HELP)
        }),
    )
}
