import sonarjs from 'eslint-plugin-sonarjs'
import tseslint from 'typescript-eslint'

// These diagnostics require context. They are kept separate from blocking lint.
const review = {
  meta: { schema: [] },
  create(context) {
    const source = context.sourceCode
    return {
      Program() {
        for (const comment of source.getAllComments()) {
          if (
            /\bTODO\b/i.test(comment.value) &&
            !/(?:#\d+|[A-Z]+-\d+|https?:\/\/\S+)/.test(comment.value)
          ) {
            context.report({
              loc: comment.loc,
              message: 'Link the TODO to an issue or documented decision.',
            })
          }
        }
      },
      'TSAsExpression, TSTypeAssertion'(node) {
        const annotation = source.getText(node.typeAnnotation)
        if (annotation === 'const') return
        const line = node.loc.start.line
        // A nearby unrelated comment or TODO is not an explanation of the cast.
        const documented = source
          .getAllComments()
          .some(
            (comment) =>
              (comment.loc.end.line === line - 1 || comment.loc.start.line === line) &&
              /^\s*type rationale:\s*\S/i.test(comment.value),
          )
        if (documented) return
        context.report({
          node,
          message: 'Prefer narrowing or document why this assertion is valid: ' + annotation,
        })
      },
    }
  },
}

export default [
  {
    files: ['src/**/*.ts', 'scripts/**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { sonarjs, qa: { rules: { review } } },
    rules: {
      'qa/review': 'warn',
      'max-params': ['warn', 4],
      'sonarjs/cognitive-complexity': ['warn', 12],
    },
  },
]
