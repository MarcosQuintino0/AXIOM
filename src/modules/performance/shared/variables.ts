type Data = Record<string, unknown>

const isData = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Replace ${NAME} in every text of the login body with the environment variable. */
export function expandVariables(value: unknown, env: NodeJS.ProcessEnv): unknown {
  if (typeof value === 'string')
    return value.replace(/\$\{(\w+)\}/g, (_, name: string) => {
      const found = env[name]
      if (found === undefined) throw new Error('Variável de ambiente não definida: ' + name)
      return found
    })
  if (Array.isArray(value)) return value.map((item) => expandVariables(item, env))
  if (!isData(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, expandVariables(item, env)]),
  )
}
