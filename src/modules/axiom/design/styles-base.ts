import { dark, families, light, radii, spacing, typeScale, weights } from './tokens.js'

const variables = (values: Record<string, string>) =>
  Object.entries(values)
    .map(([name, value]) => `--${name}:${value}`)
    .join(';')

const scale = [
  ...Object.entries(typeScale).map(
    ([name, [size, line]]) => `--type-${name}:${size}px/${line}px var(--ui)`,
  ),
  ...Object.entries(weights).map(([name, value]) => `--weight-${name}:${value}`),
  ...spacing.map((value) => `--space-${value}:${value}px`),
  ...Object.entries(radii).map(([name, value]) => `--radius-${name}:${value}px`),
].join(';')

const face = (family: string, file: string, weight: string) =>
  `@font-face{font-family:'${family}';src:url('/fonts/${file}.woff2') format('woff2');font-weight:${weight};font-style:normal;font-display:swap}`

/** Variables, fonts and element defaults. */
export const base = `
${face('Hanken Grotesk', 'hanken-grotesk', '100 900')}
${face('JetBrains Mono', 'jetbrains-mono', '500')}
:root{color-scheme:dark;${variables(dark)};--ui:${families.ui};--mono:${families.code};${scale}}
:root.light{color-scheme:light;${variables(light)}}
*{box-sizing:border-box}
body{margin:0;background:var(--canvas);color:var(--text);font:var(--weight-regular) var(--type-body);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
h1,h2,h3,p,ol,ul,dl,dd,figure{margin:0}
h1{font:var(--weight-bold) var(--type-title);letter-spacing:-.02em;text-wrap:balance}
h2{font:var(--weight-medium) var(--type-section)}
h3{font:var(--weight-medium) var(--type-item)}
p{max-width:72ch;color:var(--text-muted)}
b,strong,th{font-weight:var(--weight-medium)}
small{display:block;font:var(--weight-regular) var(--type-label);color:var(--text-muted)}
a{color:var(--action);text-underline-offset:4px}
code{font:500 13px/20px var(--mono);color:var(--text-muted);overflow-wrap:anywhere}
ol,ul{padding-left:var(--space-20)}li+li{margin-top:var(--space-8)}
hr{width:100%;margin:0;border:0;border-top:1px solid var(--line)}
svg{flex:none}
::selection{background:var(--action);color:var(--on-action)}
input,textarea,select{caret-color:var(--action);accent-color:var(--action)}
:focus-visible{outline:3px solid var(--action);outline-offset:2px}
[hidden]{display:none!important}
.sr{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.tone-pass{--tone-text:var(--pass-text);--tone-surface:var(--pass-surface);--tone-fill:var(--pass-fill)}
.tone-fail{--tone-text:var(--fail-text);--tone-surface:var(--fail-surface);--tone-fill:var(--fail-fill)}
.tone-warn{--tone-text:var(--warn-text);--tone-surface:var(--warn-surface);--tone-fill:var(--warn-fill)}
.tone-run{--tone-text:var(--run-text);--tone-surface:var(--run-surface);--tone-fill:var(--run-fill)}
.tone-idle{--tone-text:var(--text-muted);--tone-surface:var(--raised);--tone-fill:var(--idle-fill)}
`
