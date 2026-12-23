import { paperStyle } from './style.js'

/**
 * Additions of the ticket to the light A4 stylesheet. On a phone a wide table rolls in its own
 * box, with whole words; only code may break anywhere.
 */
export const ticketStyle = `${paperStyle}
.aceite{list-style:none;padding:0}
.caixa{display:inline-block;width:.8em;height:.8em;border:1px solid var(--texto);border-radius:2px;margin-right:.6em;vertical-align:-.05em}
.prints.lado{display:grid;grid-template-columns:1fr 1fr;gap:0 4mm;align-items:start}
.prints figure{margin:.3em 0 .6em}
.prints figure img{width:auto;max-width:100%;max-height:62mm}
.prints figure img[alt^="Tela "]{max-height:46mm}
pre:not(.diff){break-inside:avoid}
td.num{white-space:nowrap}
h1{margin-bottom:.3em}
@media screen and (max-width:480px){table{display:block;overflow-x:auto}th,td{overflow-wrap:normal;word-break:normal}td code{overflow-wrap:anywhere}}
`
