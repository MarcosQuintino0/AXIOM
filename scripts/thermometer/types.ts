/** One fixed, synthetic case. */
export interface Case {
  id: string
  /** True for a planted defect that must be found; false for correct input that must stay quiet. */
  defect: boolean
  /** Number of fixed repetitions, such as seeds. One when absent. */
  total?: number
  /** How many times the product gave the right answer, from zero to `total`. */
  check: () => number
}

export interface Area {
  name: string
  /** Build the cases against the product sources found under `root`. */
  cases: (root: string) => Promise<Case[]>
}
