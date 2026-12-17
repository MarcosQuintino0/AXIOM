import type { WebScript } from './input.js'
import { literal } from './literal.js'

function playwrightAction(step: WebScript['actions'][number]) {
  switch (step.action) {
    case 'visit':
      return 'await page.goto(' + literal(step.path) + ')'
    case 'fill':
      return (
        'await page.getByTestId(' + literal(step.testId) + ').fill(' + literal(step.value) + ')'
      )
    case 'click':
      return 'await page.getByTestId(' + literal(step.testId) + ').click()'
  }
}

function cypressLocator(id: string) {
  return 'cy.get(' + literal('[data-testid="' + id + '"]') + ')'
}

function cypressAction(step: WebScript['actions'][number]) {
  switch (step.action) {
    case 'visit':
      return 'cy.visit(' + literal(step.path) + ')'
    case 'fill': {
      const clear = cypressLocator(step.testId) + '.clear()'
      return step.value
        ? clear +
            '\n  ' +
            cypressLocator(step.testId) +
            '.type(' +
            literal(step.value) +
            ', { parseSpecialCharSequences: false })'
        : clear
    }
    case 'click':
      return cypressLocator(step.testId) + '.click()'
  }
}

function cypressComponent(steps: string[], selector: string, click: boolean) {
  if (!click)
    return `export function prepareResult() {
  ${steps.join('\n  ')}

  return cy.get(${selector})
}
`
  const last = steps.pop()
  return `export function prepareResult() {
  ${steps.join('\n  ')}

  const target = ${selector}
  let previous: string | null | undefined
  cy.document().then((doc) => {
    const visibleResults = Array.from(doc.querySelectorAll<HTMLElement>(target))
      .filter((element) => Cypress.dom.isVisible(element))
    if (visibleResults.length > 1) throw new Error('Ambiguous result before click')
    const field = visibleResults[0]
    previous = field ? field.innerText : null
    if (previous !== null && typeof previous !== 'string') throw new Error('Result before click must be an HTML element')
  })
  ${last}

  return {
    result: cy.get(target),
    beforeClick() {
      if (previous === undefined) throw new Error('Missing sample before click')
      return previous
    },
  }
}
`
}

function playwrightComponent(steps: string[], subject: string, click: boolean) {
  const last = click ? steps.pop() : undefined
  const finish = last
    ? `const result = page.getByTestId(${subject})
  const texts = await result.filter({ visible: true }).allInnerTexts()
  if (texts.length > 1) throw new Error('Ambiguous result before click')
  const beforeClick = texts.length ? texts[0] : null
  if (beforeClick !== null && typeof beforeClick !== 'string') throw new Error('Result before click must be an HTML element')
  ${last}

  return { result, beforeClick }`
    : `return page.getByTestId(${subject})`
  return `import type { Page } from '@playwright/test'

export async function prepareResult(page: Page) {
  ${steps.join('\n  ')}

  ${finish}
}
`
}

/** Read the target once before the last click. The click stays outside assertion retries. */
export function webPreparation(
  profile: 'cypress' | 'playwright',
  script: WebScript,
  target: string,
) {
  const click = script.actions.at(-1)?.action === 'click'
  const binding = click ? '{ result, beforeClick }' : 'result'
  const helper =
    profile === 'cypress'
      ? cypressComponent(
          script.actions.map(cypressAction),
          literal('[data-testid="' + target + '"]'),
          click,
        )
      : playwrightComponent(script.actions.map(playwrightAction), literal(target), click)
  return { click, binding, helper }
}
