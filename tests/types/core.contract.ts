import { read } from '../../src/core/persistence/json.js'
import type { Mission, RunState } from '../../src/core/types.js'

// These expressions are checked by tsc only. A permissive index signature makes
// the typecheck fail because the expected compiler error disappears.
declare const mission: Mission
declare const session: RunState

mission.prompt?.toUpperCase()
session.runs.map((run) => run.status)

// @ts-expect-error A misspelled prompt must never be accepted as a dynamic field.
void mission.promtp
// @ts-expect-error A misspelled run ledger must never be accepted as a dynamic field.
void session.runss
// @ts-expect-error Even nested budget fields must be closed.
void mission.budget?.maxRunss
// @ts-expect-error Untyped file input must be narrowed before reading its properties.
void read('mission.json').prompt
// @ts-expect-error Database grants cannot add arbitrary options.
void mission.database?.tabels
