export type Verdict = 'passed' | 'failed' | 'disabled'
export type Attempts = ReadonlyMap<string, Verdict>

/** Require exactly the same tests and report inconsistent observations even if the last one passed. */
export function analyzeRuns(runs: Attempts[]) {
  if (runs.length < 2 || runs.some((run) => !run.size))
    throw new Error('At least two populated test runs are required')
  const keys = Array.from(new Set(runs.flatMap((run) => Array.from(run.keys())))).sort()
  const problems = []
  for (const test of keys) {
    const outcomes = runs.map((run) => run.get(test) ?? 'missing')
    if (outcomes.every((value) => value === 'passed')) continue
    const intermittent = outcomes.includes('passed') && outcomes.includes('failed')
    problems.push({ test, outcomes, intermittent })
  }
  return { runs: runs.length, tests: keys.length, problems, passed: problems.length === 0 }
}
