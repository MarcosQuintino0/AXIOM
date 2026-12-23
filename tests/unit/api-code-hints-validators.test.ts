import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { inspectContracts } from '../../src/modules/automation/api/contract.js'
import { discoverApi } from '../../src/modules/automation/api/discovery.js'
import { readCodeHints, type ValidatorHint } from '../../src/modules/automation/api/hints/index.js'

const backend = (id: string, file: string, lines: string[]) => ({
  id,
  kind: 'backend' as const,
  path: file,
  content: lines.join('\n'),
})

const constraints = (hints: ValidatorHint[], field: string) =>
  Object.fromEntries(
    hints.filter((hint) => hint.field === field).map((hint) => [hint.constraint, hint.value]),
  )

const first = (hints: ValidatorHint[], field: string) => hints.find((hint) => hint.field === field)

const java = [
  'import jakarta.validation.constraints.*;',
  'import jakarta.validation.Valid;',
  '@RequestMapping("/v2")',
  'class Loans {',
  '  @PostMapping("/loans")',
  '  void create(@Valid @RequestBody LoanRequest body, @RequestParam("size") @Max(50) int limit) {}',
  '}',
  'class LoanRequest {',
  '  @NotNull @Min(1) @Max(MAX) private Integer quantity;',
  '  @NotBlank @Size(min = 2, max = 8) String code;',
  '  @DecimalMin(value = "1.5", inclusive = false) @PositiveOrZero BigDecimal price;',
  '  @Pattern(regexp = "[a-z]+") @Email(groups = Create.class) String password;',
  '  List<@NotEmpty String> tags;',
  '  String plain;',
  '}',
  'record Unused(@Positive long amount) {}',
]

test('Bean Validation hints stay unreviewed and link only through the signature', () => {
  const { validators } = readCodeHints([backend('loans', 'Loans.java', java)])

  assert.ok(validators.every((hint) => hint.origin === 'code-hint'))
  assert.ok(validators.every((hint) => hint.authority === 'unreviewed'))
  assert.deepEqual(constraints(validators, 'quantity'), {
    required: true,
    nullable: false,
    minimum: 1,
    maximum: null,
  })
  const computed = validators.find((hint) => hint.omitted === 'non-literal')
  assert.ok(computed?.ambiguity.includes('non-literal-value'))
  assert.deepEqual(constraints(validators, 'code'), {
    required: true,
    nullable: false,
    notBlank: true,
    minLength: 2,
    maxLength: 8,
  })
  assert.deepEqual(constraints(validators, 'price'), { exclusiveMinimum: 1.5, minimum: 0 })
  assert.deepEqual(constraints(validators, 'password'), { pattern: null, format: 'email' })
  assert.equal(first(validators, 'password')?.omitted, 'sensitive-field')
  assert.ok(first(validators, 'tags')?.ambiguity.includes('type-argument-constraint'))
  assert.equal(first(validators, 'plain'), undefined)
  assert.deepEqual(first(validators, 'quantity')?.operations, [
    { line: 5, method: 'POST', path: '/v2/loans' },
  ])
  assert.equal(first(validators, 'size')?.location, 'query')
  assert.equal(first(validators, 'amount')?.unlinkedReason, 'type-not-in-route-signature')
})

test('unverified annotation origin, missing activation and repeated types are explicit', () => {
  const { validators } = readCodeHints([
    backend('a', 'A.java', [
      'import lombok.NotNull;',
      'class A { @PostMapping("/a") void create(@RequestBody Item item) {} }',
      'class Item { @NotNull String name; @Min(1) int count; }',
    ]),
    backend('b', 'B.java', ['class Twice { @Min(1) int left; }', 'class Twice {}']),
  ])

  assert.ok(first(validators, 'name')?.ambiguity.includes('non-validation-import'))
  assert.ok(first(validators, 'count')?.ambiguity.includes('annotation-origin-unverified'))
  assert.ok(first(validators, 'count')?.ambiguity.includes('validation-not-activated'))
  assert.equal(first(validators, 'left')?.unlinkedReason, 'ambiguous-type-name')
})

const python = [
  'app = FastAPI()',
  'class Loan(BaseModel):',
  '    quantity: int = Field(ge=1, le=LIMIT)',
  '    note: str | None',
  '    code: Optional[str] = Field(None, min_length=2, pattern=r"^[A-Z]+$")',
  '    tags: list[str] = Field(default_factory=list, max_length=3)',
  '    password: str = Field(pattern="abc", min_length=8)',
  '    ratio: Annotated[float, Field(gt=0, lt=1, multiple_of=0.5)]',
  '    alias_like: Money = Field(..., alias="money")',
  '    model_config = {}',
  '    @field_validator("note")',
  '    def check(cls, value): return value',
  'class Child(Loan):',
  '    extra: int = 7',
  'class Row(Base):',
  '    size: int = Field(1)',
  '@app.post("/loans/{loan_id}")',
  'def create(',
  '    loan: Loan,',
  '    loan_id: int = Path(..., ge=1),',
  '    limit: int = Query(10, le=50),',
  '):',
  '    pass',
]

test('Pydantic requiredness and nullability are independent and defaults are never copied', () => {
  const { validators } = readCodeHints([backend('loan', 'loan.py', python)])

  assert.deepEqual(constraints(validators, 'note'), { required: true, nullable: true })
  assert.deepEqual(constraints(validators, 'code'), {
    required: false,
    nullable: true,
    default: true,
    minLength: 2,
    pattern: '^[A-Z]+$',
  })
  assert.deepEqual(constraints(validators, 'tags'), {
    required: false,
    nullable: false,
    default: true,
    maxItems: 3,
  })
  assert.deepEqual(constraints(validators, 'ratio'), {
    required: true,
    nullable: false,
    exclusiveMinimum: 0,
    exclusiveMaximum: 1,
    multipleOf: 0.5,
  })
  assert.equal(constraints(validators, 'quantity').maximum, null)
  assert.equal(constraints(validators, 'password').pattern, null)
  assert.ok(first(validators, 'alias_like')?.ambiguity.includes('alias-declared'))
  assert.ok(first(validators, 'alias_like')?.ambiguity.includes('type-alias-possible'))
  assert.equal(constraints(validators, 'extra').required, false)
  assert.ok(first(validators, 'size')?.ambiguity.includes('base-model-unverified'))
  assert.equal(first(validators, 'model_config'), undefined)
})

test('Pydantic models and markers link to the handler that declares them', () => {
  const { validators } = readCodeHints([backend('loan', 'loan.py', python)])
  const operation = [{ line: 17, method: 'POST', path: '/loans/{loan_id}' }]

  assert.deepEqual(first(validators, 'quantity')?.operations, operation)
  assert.ok(first(validators, 'quantity')?.ambiguity.includes('custom-validator-present'))
  assert.equal(first(validators, 'loan_id')?.location, 'path')
  assert.deepEqual(constraints(validators, 'limit'), {
    required: false,
    nullable: false,
    default: true,
    maximum: 50,
  })
  assert.equal(first(validators, 'extra')?.unlinkedReason, 'type-not-in-route-signature')
})

test('OpenAPI hints carry nullability, bounded enums and patterns without sensitive values', () => {
  const properties = {
    old: { type: 'string', nullable: true, pattern: '^a+$' },
    recent: { type: ['integer', 'null'], exclusiveMinimum: 2 },
    flagged: { type: 'integer', minimum: 3, exclusiveMinimum: true, maximum: 9 },
    broken: { exclusiveMaximum: true },
    mixed: { type: ['string', 'integer'] },
    wide: { enum: Array.from({ length: 25 }, (_, index) => index) },
    odd: { enum: ['ok', { nested: true }, 'x'.repeat(81)] },
    apiKey: { enum: ['value-one'], pattern: 'value-two' },
    long: { pattern: 'y'.repeat(201) },
    leaked: { pattern: 'password=value-three' },
  }
  const schema = { type: 'object', properties }
  const post = { requestBody: { content: { 'application/json': { schema } } } }
  const content = JSON.stringify({ paths: { '/a': { post } } })
  const view = inspectContracts([{ id: 'api', kind: 'openapi', content }])('api', '/a', 'POST')
  const field = new Map(view?.body?.fields.map((entry) => [entry.field, entry] as const))

  assert.partialDeepStrictEqual(field.get('old'), { nullable: true, pattern: '^a+$' })
  assert.partialDeepStrictEqual(field.get('recent'), { type: 'integer', nullable: true })
  assert.partialDeepStrictEqual(field.get('recent'), { limits: { exclusiveMinimum: 2 } })
  assert.partialDeepStrictEqual(field.get('flagged'), {
    limits: { exclusiveMinimum: 3, maximum: 9 },
  })
  assert.partialDeepStrictEqual(field.get('broken'), { review: true, limits: {} })
  assert.partialDeepStrictEqual(field.get('mixed'), { type: null, review: true })
  assert.partialDeepStrictEqual(field.get('wide'), { enumSize: 25, enumTruncated: true })
  assert.partialDeepStrictEqual(field.get('odd'), { enum: ['ok'], enumOmitted: 'non-literal' })
  assert.partialDeepStrictEqual(field.get('apiKey'), {
    patternOmitted: 'sensitive-field',
    enumOmitted: 'sensitive-field',
  })
  assert.partialDeepStrictEqual(field.get('long'), { patternOmitted: 'too-long' })
  assert.partialDeepStrictEqual(field.get('leaked'), { patternOmitted: 'looks-secret' })
  assert.doesNotMatch(JSON.stringify(view), /value-one|value-two|value-three/u)
})

test('api discover reports code hints and full operation names without a contract', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'qa-code-hints-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const delivery = {
    organization: 'Lab',
    product: 'Loans',
    version: '1',
    environment: 'lab',
    profile: 'synthetic',
    components: { api: '1' },
  }
  const sources = [{ id: 'loans', kind: 'backend', path: 'Loans.java' }]
  await writeFile(path.join(root, 'Loans.java'), java.join('\n'))
  await writeFile(path.join(root, 'sources.json'), JSON.stringify({ schema: 1, delivery, sources }))

  const report = await discoverApi(root, ['sources.json'])

  assert.deepEqual(
    report.operations.map((entry) => entry.operation),
    ['POST /v2/loans'],
  )
  assert.equal(report.codeHints.routes[0]?.status, 'resolved')
  assert.ok(report.codeHints.validators.length > 0)
  assert.equal(report.codeHints.validatorsTruncated, false)
})
