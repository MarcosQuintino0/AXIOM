/** Match a case ID token without its surrounding brackets. */
export const CASE_ID = /^[a-z\d][a-z\d._:-]{0,239}$/i

/** Capture the contents of the last bracket pair when it ends the title. */
export const FINAL_CASE_BRACKETS = /\[([^[\]]*)\]$/
