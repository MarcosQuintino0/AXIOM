/** Bump whenever a row changes, so that previous plans are reviewed again. */
export const TABLE_VERSION = '1'

export const RISKS = ['low', 'medium', 'high'] as const
export type Risk = (typeof RISKS)[number]

/** Portuguese label, the lowest risk at which the family is mandatory and the minimum proof. */
export const FAMILIES = {
  contract: ['Contrato', 'low', 'Status, formato e campos da resposta conforme a regra'],
  nulls: ['Nulos e ausências', 'medium', 'Campo ausente, nulo e vazio, cada um com o seu esperado'],
  boundaries: [
    'Fronteiras',
    'medium',
    'Valor no limite, imediatamente antes e imediatamente depois',
  ],
  partitions: [
    'Partições de valores',
    'medium',
    'Um representante de cada classe válida e inválida',
  ],
  calculation: ['Cálculo', 'low', 'Valor exato derivado da regra, não copiado da resposta'],
  'error-precedence': ['Erros e precedência', 'medium', 'Dois erros juntos e qual deles responde'],
  persistence: ['Persistência', 'low', 'GET novo da mesma entidade e de um vizinho'],
  'rejection-no-effect': ['Recusa sem efeito', 'low', 'Estado antes e depois da recusa'],
  concurrency: ['Concorrência', 'medium', 'Duas ações simultâneas e o estado final'],
  states: ['Estados', 'medium', 'Transição permitida e transição proibida, com o estado lido'],
  idempotency: ['Idempotência', 'medium', 'Repetição da mesma chamada e o efeito acumulado'],
  async: [
    'Assíncrono',
    'medium',
    'Espera por condição observável, sucesso e falha do processamento',
  ],
  time: ['Tempo', 'medium', 'Virada de dia, fuso e data inválida'],
  isolation: ['Isolamento', 'low', 'Outro dono não lê nem altera o dado'],
  roles: ['Perfis', 'low', 'Perfil permitido e perfil recusado'],
  properties: ['Propriedades', 'high', 'Invariante que vale para muitas entradas geradas'],
  metamorphic: ['Metamórficos', 'high', 'Relação esperada entre duas execuções relacionadas'],
  compatibility: ['Compatibilidade', 'medium', 'Cliente da versão anterior continua atendido'],
  recovery: ['Recuperação', 'high', 'Falha simulada, nova tentativa e estado consistente'],
  cleanup: ['Limpeza', 'low', 'Massa criada removida e remoção conferida'],
} as const satisfies Record<string, readonly [string, Risk, string]>

export type Family = keyof typeof FAMILIES

/** Closed vocabulary of contract traits: the families each one calls for and why. */
export const TRAITS = {
  'numeric-input': ['Recebe número', ['boundaries', 'partitions', 'properties']],
  'optional-or-nullable': ['Tem campo opcional ou anulável', ['nulls']],
  'enum-or-format': ['Tem domínio fechado ou formato', ['partitions']],
  'bounded-range': ['Tem faixa com limites', ['boundaries', 'partitions']],
  calculation: ['Calcula um valor', ['calculation', 'properties', 'metamorphic']],
  rounding: ['Arredonda', ['calculation', 'boundaries']],
  'multiple-errors': ['Pode ter vários erros ao mesmo tempo', ['error-precedence']],
  writes: ['Grava dados', ['persistence', 'rejection-no-effect']],
  deletes: ['Exclui dados', ['persistence', 'rejection-no-effect']],
  stateful: ['Tem estados', ['states', 'rejection-no-effect']],
  repeatable: ['Pode ser repetida ou promete idempotência', ['idempotency']],
  concurrent: ['Aceita ações concorrentes', ['concurrency']],
  asynchronous: ['Processa de forma assíncrona', ['async']],
  'date-or-timezone': ['Depende de data ou fuso', ['time']],
  'multi-tenant': ['Tem vários donos ou inquilinos', ['isolation']],
  roles: ['Depende de perfil', ['roles']],
  'pagination-or-filter': ['Pagina ou filtra', ['partitions', 'metamorphic']],
  'versioned-contract': ['Tem versão de contrato', ['compatibility']],
  'recoverable-failure': ['Tem falha recuperável', ['recovery']],
  'creates-data': ['Cria massa de teste', ['cleanup']],
} as const satisfies Record<string, readonly [string, readonly Family[]]>

export type Trait = keyof typeof TRAITS

export const FAMILY_IDS = Object.keys(FAMILIES).filter((key): key is Family =>
  Object.hasOwn(FAMILIES, key),
)
export const TRAIT_IDS = Object.keys(TRAITS).filter((key): key is Trait =>
  Object.hasOwn(TRAITS, key),
)
