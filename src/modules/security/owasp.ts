const OWASP_TITLES: Readonly<Record<string, string>> = {
  A01: 'A01:2021 Controle de acesso quebrado',
  A02: 'A02:2021 Falhas criptográficas',
  A03: 'A03:2021 Injeção',
  A04: 'A04:2021 Design inseguro',
  A05: 'A05:2021 Configuração incorreta de segurança',
  A06: 'A06:2021 Componentes vulneráveis e desatualizados',
  A07: 'A07:2021 Falhas de identificação e autenticação',
  A08: 'A08:2021 Falhas de integridade de software e dados',
  A09: 'A09:2021 Falhas de registro e monitoramento',
  A10: 'A10:2021 Falsificação de requisição no servidor (SSRF)',
}

const BY_CWE: Readonly<Record<string, readonly number[]>> = {
  A01: [
    22, 23, 35, 36, 73, 200, 201, 219, 264, 275, 284, 285, 352, 359, 377, 425, 441, 497, 538, 540,
    548, 552, 566, 601, 639, 651, 668, 706, 862, 863, 913, 922, 1275,
  ],
  A02: [
    259, 261, 296, 310, 319, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 335, 336, 337,
    338, 340, 347, 523, 720, 757, 759, 760, 780, 818, 916,
  ],
  A03: [
    20, 74, 75, 77, 78, 79, 80, 83, 87, 88, 89, 90, 91, 93, 94, 95, 96, 97, 98, 99, 113, 116, 138,
    184, 470, 471, 564, 610, 643, 644, 652, 917,
  ],
  A04: [
    73, 183, 209, 213, 235, 256, 257, 266, 269, 280, 311, 312, 313, 316, 419, 430, 434, 444, 451,
    472, 501, 522, 525, 539, 579, 598, 602, 642, 646, 650, 653, 656, 657, 799, 807, 840, 841, 927,
    1021, 1173, 362, 367, 770,
  ],
  A05: [
    2, 11, 13, 15, 16, 260, 315, 520, 526, 537, 541, 547, 611, 614, 756, 776, 942, 1004, 1032, 1174,
    693,
  ],
  A06: [937, 1035, 1104],
  A07: [
    255, 287, 288, 290, 294, 295, 297, 300, 302, 304, 306, 307, 346, 384, 521, 613, 620, 640, 798,
    940, 1216,
  ],
  A08: [345, 353, 426, 494, 502, 565, 784, 829, 830, 915],
  A09: [117, 223, 532, 778],
  A10: [918],
}

const CWE_INDEX = new Map<number, string>()
for (const [category, numbers] of Object.entries(BY_CWE))
  for (const number of numbers) if (!CWE_INDEX.has(number)) CWE_INDEX.set(number, category)

/** Pull numeric CWE identifiers out of strings such as "CWE-89: SQL Injection". */
function cweNumbers(values: readonly string[]): number[] {
  return values.flatMap((value) =>
    [...value.matchAll(/CWE-?(\d{1,4})/gi)].map((match) => Number(match[1])),
  )
}

/** Pick the OWASP Top 10 (2021) category for a CWE list, or from an explicit "A03:2021" hint. */
export function owaspFor(cwes: readonly string[], hint = ''): string {
  const explicit = /\bA(0[1-9]|10)\b/.exec(hint)
  if (explicit?.[1]) return OWASP_TITLES['A' + explicit[1]] ?? 'Sem categoria'
  for (const number of cweNumbers(cwes)) {
    const category = CWE_INDEX.get(number)
    if (category) return OWASP_TITLES[category] ?? 'Sem categoria'
  }
  return 'Sem categoria OWASP'
}

/** Normalise "CWE-89: ..." and bare numbers into the "CWE-89" form. */
export function normaliseCwe(values: readonly string[]): string[] {
  return [
    ...new Set(
      cweNumbers(values.map((value) => (/^\d+$/.test(value) ? 'CWE-' + value : value))).map(
        (number) => 'CWE-' + number,
      ),
    ),
  ]
}
