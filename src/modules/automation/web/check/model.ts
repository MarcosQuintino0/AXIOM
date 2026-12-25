import type ts from 'typescript'

import { literal, tagOf } from '../../standards/ast.js'

export interface Issue {
  codigo: string
  nivel: 'bloqueio' | 'alerta'
  onde: string
  mensagem: string
}

/** A finding that stops the delivery. The message says how to fix it. */
export function blocker(codigo: string, onde: string, mensagem: string): Issue {
  return { codigo, nivel: 'bloqueio', onde, mensagem }
}

/** A finding for review. It does not stop the delivery. */
export function alert(codigo: string, onde: string, mensagem: string): Issue {
  return { codigo, nivel: 'alerta', onde, mensagem }
}

/** The case ID written in the tag of a test. */
export const caseOf = (test: ts.CallExpression) => literal(tagOf(test))?.replace(/^@/, '')
