export const stylesheet = `
* { box-sizing: border-box; }
:root {
  color-scheme: dark;
  --bg: #14151a;
  --base: #1c1d24;
  --sub: #24252f;
  --line: #343540;
  --text: #f6f5fc;
  --fade: #bcbdcc;
  --ghost: #989cac;
  --fe: #c1acff;
  --be: #74dfcf;
  --bad: #ffaaa1;
  --good: #87e1c6;
  --pending: #edcb8e;
  --bar: #424450;
}
body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.48 'Segoe UI', system-ui, sans-serif; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.frontend { --ink: var(--fe); --glow: #332d4b; }
.backend { --ink: var(--be); --glow: #203e3d; }
a { color: inherit; text-decoration: none; }
a:focus-visible, summary:focus-visible { outline: 3px solid var(--ink); outline-offset: -2px; }
h1, h2, h3, p, ul { margin: 0; }
h1, h2, h3 { line-height: 1.2; font-weight: 650; letter-spacing: -.035em; }
h1 { font-size: clamp(27px, 3vw, 35px); }
h2 { font-size: 23px; }
p, small { color: var(--fade); }
small { font-size: 14px; }
ul { padding: 0; list-style: none; }
svg { flex-shrink: 0; display: block; }
summary { cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display:none; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.view, .module-panel, .nav [data-when], .module-choice .selected-choice { display: none; }
.view:target, .view:has(.module-panel:target), .view.initial { display: block; }
body:has(.view:target, .module-panel:target) .view:not(:target):not(:has(.module-panel:target)) { display: none; }
.module-panel:target { display: block; }
.view:has(.has-counterpart:target) .fallback { display: none; }
.view { min-height: 100vh; }
.module-panel { scroll-margin-block-start: 210px; }
.wrap { max-width: 1170px; margin: auto; padding: 0 36px; }
header { border-bottom: 1px solid var(--line); background: #18191f; }
header .wrap, .brand, .nav, .nav a, .start, .nrow, .lhs, .test, .back, .foot, .brandline, .listhead { display: flex; align-items: center; }
header .wrap, .start, .nrow, .foot, .listhead { justify-content: space-between; }
header .wrap { min-height: 76px; gap: 20px; }
.brand, .brandline { gap: 12px; }
.brand { font-size: 19px; font-weight: 650; letter-spacing: -.045em; white-space: nowrap; }
.brand svg { color: var(--ink); }
.product { padding-left: 18px; margin-left: 6px; border-left: 1px solid var(--line); color: var(--fade); font-size: 14px; }
.nav { gap: 7px; }
.nav a { gap: 9px; min-height: 42px; padding: 0 16px; border-radius: 9px; font-size: 15px; font-weight: 550; color: var(--fade); }
.nav a[aria-current] { background: var(--glow); color: var(--ink); }
.nav a:hover, .module:hover, summary:hover { background: var(--sub); color: white; }
.start { padding: 34px 0 27px; gap: 12px; }
.scope { font-size: 13px; color: var(--fade); text-align: end; max-width: 45%; }
.scope-notice { display: block; color: var(--pending); margin-top: 3px; }
.print-method, .print-product, .print-verification, .print-back { display: none; }
.layout { display: grid; grid-template-columns: 282px minmax(0, 1fr); align-items: start; background: var(--base); border: 1px solid var(--line); border-radius: 20px; overflow: hidden; }
.modules { padding: 28px 13px 24px; }
.modules h2 { font-size: 19px; padding: 0 12px 15px; }
.module { display: block; padding: 15px 13px 17px; border-radius: 11px; min-height: 78px; }
.module[aria-current] { background: var(--glow); }
.module[aria-current] b, .module[aria-current] svg { color: var(--ink); }
.lhs { gap: 11px; min-width: 0; }
.lhs svg { color: var(--fade); }
.module b { font-size: 16px; font-weight: 620; letter-spacing: -.02em; }
.module strong { margin-left: 8px; font-size: 16px; font-weight: 650; text-align: end; }
.line { display: block; background: var(--bar); height: 5px; border-radius: 5px; overflow: hidden; margin: 11px 0 0 31px; }
.line.no-basis { background: transparent; }
.line i { display: block; height: 100%; background: var(--ink); border-radius: inherit; }
.mini { display: none; }
.detail { min-width: 0; border-left: 1px solid var(--line); padding: 29px 31px 24px; min-height: 490px; background: #1a1b22; }
.back { display: none; }
.intro { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.intro h2 { font-size: 30px; margin-bottom: 5px; }
.intro p { font-size: 15px; }
.pct { font-family: Bahnschrift, 'Segoe UI', sans-serif; font-weight: 570; font-size: 47px; line-height: 1; letter-spacing: -.055em; color: var(--ink); }
.empty-value, .module strong.empty-value { font-size: 14px; font-weight: 550; color: var(--fade); }
.pct.empty-value { font-size: clamp(17px, 3vw, 26px); letter-spacing: -.03em; white-space: nowrap; }
.stripe { margin: 19px 0 12px; display: flex; gap: 5px; }
.stripe i { height: 18px; flex: 1; border-radius: 4px; background: var(--ink); }
.stripe .empty, .stripe.continuous { background: repeating-linear-gradient(120deg, #363743, #363743 3px, #2e2f3b 3px, #2e2f3b 6px); border: 1px solid #545562; }
.stripe.continuous { border-radius: 4px; overflow: hidden; }
.stripe.continuous i { flex: none; }
.legend { display: flex; align-items: center; gap: 8px 21px; flex-wrap: wrap; color: var(--fade); font-size: 14px; }
.legend span { display: inline-flex; gap: 8px; align-items: center; }
.legend span::before { content: ''; display: inline-block; width: 10px; height: 10px; border-radius: 3px; background: var(--ink); }
.legend .empty::before { background: #343541; border: 1px solid #686a7c; }
.legend .pending::before { background: var(--pending); }
.legend .danger::before { display: none; }
.danger { color: var(--bad); font-weight: 550; }
.legend .danger { margin-left: auto; }
.listhead { margin: 32px 0 10px; gap: 9px; }
.listhead h3 { font-size: 18px; }
.listhead small { font-size: 13px; }
.no-modules, .no-areas { padding: 18px 15px; }
.group, .module-choice + .module-choice, .item + .item { border-top: 1px solid var(--line); }
.module-choice + .module-choice { border-top-color: transparent; }
.group:last-of-type { border-bottom: 1px solid var(--line); }
.group > summary { display: grid; grid-template-columns: minmax(0, 1fr) 60px minmax(68px, 115px) 50px 18px; gap: 14px; align-items: center; min-height: 66px; padding: 12px 2px; }
.title { font-weight: 570; font-size: 16px; line-height: 1.36; }
.title small { font: 13px/1.45 'Cascadia Mono', monospace; display: block; margin-top: 4px; }
.group summary .line { margin: 0; height: 6px; }
.ratio { text-align: right; color: var(--fade); font-size: 14px; }
.val { text-align: right; font-size: 16px; }
.val.empty-value { font-size: 13px; }
.group[open] > summary > .ic { transform: rotate(180deg); color: var(--ink); }
summary > .ic { color: var(--fade); }
.group[open] > summary { color: var(--ink); }
.tests { background: var(--bg); border-radius: 11px; padding: 3px 15px; margin: 0 0 14px; }
.item { position: relative; }
.test { gap: 10px; padding: 13px 28px 13px 0; font-size: 14px; }
.test .ic, .danger .ic { width: 17px; height: 17px; }
.test .ic, .test .status { color: var(--pending); }
.test.passed .ic, .test.passed .status { color: var(--good); }
.test.failed .ic, .test.failed .status { color: var(--bad); }
.test .status { font-size: 13px; margin-left: auto; text-align: right; max-width: 36%; }
.test .status small { display: block; font-size: inherit; }
.tid { font-size: 13px; color: var(--fade); width: 56px; flex-shrink: 0; }
.name { flex: 1; }
.test.long-id { display: grid; grid-template-columns: 17px minmax(0, 1fr) auto; align-items: start; gap: 3px 10px; }
.test.long-id .tid { width: auto; grid-column: 2 / 4; grid-row: 2; }
.test.long-id .name { grid-column: 2; grid-row: 1; }
.test.long-id .status { grid-column: 3; grid-row: 1; max-width: 125px; }
.bindings { padding: 0 30px 9px; color: var(--fade); font-size: 13px; }
.bindings li { display: flex; justify-content: space-between; gap: 8px; padding: 4px 0; }
.bindings span { text-align: right; }
.failpin { display: inline-block; color: var(--bad); font-size: 13px; margin-left: 6px; font-weight: 600; }
.evidence > summary { position: absolute; inset-inline-end: 0; inset-block-start: 8px; border-radius: 6px; padding: 6px; }
.evidence > summary .ic { width: 16px; height: 16px; }
.evidence-body { border-top: 1px solid var(--line); padding: 9px 0 12px 27px; color: var(--fade); font-size: 13px; }
.evidence-body ul { margin-top: 7px; }
.evidence-body li + li { margin-top: 4px; }
.attempts { padding-inline-start: 12px; border-inline-start: 2px solid var(--line); }
.attempts .attempt + .attempt { margin-top: 7px; }
.attempt.passed .attempt-result { color: var(--good); }
.attempt.failed .attempt-result { color: var(--bad); }
.foot { padding: 15px 0 30px; gap: 12px; align-items: start; }
.foot .scope-notice { display: none; }
.explain { max-width: 630px; }
.explain summary, .verification summary { display: flex; align-items: center; gap: 8px; color: var(--fade); font-size: 14px; min-height: 34px; }
.explain p, .verification p { font-size: 14px; padding: 7px 0; }
.verification { margin-top: 8px; }
.verification summary { width: fit-content; padding-right: 6px; }
.foot small { font-size: 13px; line-height: 34px; }
.explain .ic, .verification .ic { width: 17px; height: 17px; }

@media screen and (min-width: 781px) {
  .view:not(:has(.module-panel:target)) .module-panel:first-child { display: block; }
  .view:not(:has(.module-panel:target)) .module-choice:first-child .selected-choice { display: block; }
  .view:not(:has(.module-panel:target)) .module-choice:first-child .other-choice { display: none; }
}
@media screen and (max-width: 980px) {
  .wrap { padding: 0 20px; }
  .layout { grid-template-columns: 222px minmax(0, 1fr); }
  .detail { padding: 24px 20px; }
  .group > summary { gap: 10px; grid-template-columns: minmax(0, 1fr) 44px 68px 44px 20px; }
  .modules { padding: 24px 8px; }
  .module { padding: 16px 10px; }
  .lhs { gap: 8px; }
  .product { font-size: 13px; padding-left: 12px; }
}
@media screen and (max-width: 780px) {
  .wrap { padding: 0 17px; }
  header .wrap { display: block; padding-top: 18px; }
  .brandline { justify-content: space-between; }
  .brand { font-size: 17px; gap: 8px; }
  .brand svg { width: 26px; height: 26px; }
  .product { border: 0; padding: 0; margin: 0; font-size: 13px; text-align: end; }
  .nav { margin-top: 10px; gap: 6px; }
  .nav a { flex: 1; justify-content: center; padding: 0 8px; border-radius: 0; min-height: 48px; border-bottom: 3px solid transparent; }
  .nav a[aria-current] { background: none; border-color: var(--ink); }
  .start { padding: 24px 0 17px; flex-wrap: wrap; gap: 5px; }
  .scope { max-width: 100%; text-align: start; }
  h1 { font-size: 25px; }
  .layout { display: block; background: transparent; border: 0; overflow: visible; border-radius: 0; }
  .modules { padding: 0; background: var(--base); border: 1px solid var(--line); border-radius: 15px; }
  .modules h2, .view:has(.module-panel:target) .modules, .view:has(.module-panel:target) .start { display: none; }
  .module { padding: 16px 15px; border-radius: 0; min-height: 80px; }
  .module-choice + .module-choice { border-top-color: var(--line); }
  .module b { font-size: 17px; }
  .module strong { color: var(--ink); font-size: 18px; margin-left: auto; padding-left: 6px; }
  .lhs { gap: 11px; }
  .mini:not(:empty) { display: block; font-size: 13px; margin: 6px 0 0 31px; }
  .module .line { margin-top: 9px; }
  .module .ic { width: 19px; }
  .nrow::after { content: '›'; font-size: 23px; line-height: 1; margin-left: 10px; color: var(--ghost); }
  .detail { border: 0; padding: 0; background: transparent; min-height: auto; scroll-margin-block-start: 115px; }
  .back { display: flex; padding: 16px 0; gap: 6px; color: var(--ink); font-size: 15px; min-height: 56px; width: fit-content; }
  .intro h2 { font-size: 27px; }
  .intro p { font-size: 14px; }
  .pct { font-size: 41px; }
  .stripe { gap: 4px; margin-top: 14px; }
  .stripe i { height: 14px; }
  .legend { font-size: 13px; gap: 5px 14px; }
  .legend .danger { margin-left: 0; }
  .listhead { margin-top: 27px; align-items: baseline; flex-wrap: wrap; gap: 4px; }
  .listhead small { font-size: 12px; }
  .group > summary { grid-template-columns: minmax(0, 1fr) auto 46px 18px; gap: 8px; min-height: 70px; padding: 14px 0; }
  .group summary .line { grid-row: 2; grid-column: 1 / 4; height: 4px; }
  .group > summary > .ic { grid-column: 4; grid-row: 1 / 3; }
  .ratio { font-size: 13px; }
  .title small { font-size: 12px; }
  .failpin { margin: 4px 0 0; display: block; font-weight: 500; }
  .tests { background: var(--base); padding: 0 12px; }
  .test { display: grid; grid-template-columns: 18px minmax(0, 1fr) auto; align-items: start; gap: 5px 8px; }
  .test .ic { margin-top: 2px; }
  .name { grid-column: 2 / 4; grid-row: 1; }
  .tid { grid-column: 2 / 3; grid-row: 2; width: auto; }
  .test .status { grid-column: 3; grid-row: 2; max-width: 135px; }
  .foot { display: block; padding: 12px 0 26px; }
  .foot small { line-height: 1.4; display: block; margin-top: 10px; }
  .view:has(.module-panel:target) .foot .scope-notice { display: block; }
  .scope { font-size: 12px; }
}
@media screen and (max-width: 365px) {
  .wrap { padding: 0 13px; }
  .product { font-size: 11px; }
  .brandline { gap: 4px; }
  .brand { font-size: 16px; }
  .intro h2 { font-size: 24px; }
  .intro p { font-size: 13px; }
  .pct { font-size: 35px; }
  .listhead { display: block; }
  .title { font-size: 15px; }
  .group > summary { grid-template-columns: minmax(0, 1fr) auto 40px 16px; gap: 7px; }
  .ratio { font-size: 12px; }
  .group summary .val { font-size: 14px; }
}

@page {
  size: 500px 1150px;
  margin: 70px 22px 36px;
  background: #14151a;
  @top-right { content: counter(page) ' / ' counter(pages); color: #bcbdcc; font: 14px 'Segoe UI', sans-serif; }
}
@page frontend {
  @top-left { content: 'QA Intelligence / Frontend'; color: #c1acff; font: 650 16px 'Segoe UI', sans-serif; }
}
@page backend {
  @top-left { content: 'QA Intelligence / Backend'; color: #74dfcf; font: 650 16px 'Segoe UI', sans-serif; }
}
@media print {
  * { print-color-adjust: exact; }
  body { font-size: 15px; }
  .view { min-height: auto; }
  .frontend { page: frontend; }
  .backend { page: backend; }
  .wrap { max-width: none; padding: 0; }
  header, .back, .listhead small, .group > summary > .ic, .evidence, .verification, .foot { display: none; }
  .start { display: block; padding: 0 0 20px; }
  .scope { display: block; max-width: none; text-align: start; }
  .print-product { display: block; color: var(--ink); margin-top: 4px; }
  .layout { display: block; background: transparent; border: 0; border-radius: 0; overflow: visible; }
  .modules { padding: 0; background: var(--base); border: 1px solid var(--line); border-radius: 15px; }
  .modules h2 { padding: 15px 20px 5px; }
  .module-choice .module { padding: 12px 20px; min-height: auto; break-inside: avoid-page; }
  .print-method { display: block; margin-top: 30px; }
  .print-method h2 { font-size: 19px; break-after: avoid-page; }
  .print-method p { font-size: 14px; margin-top: 10px; }
  .view .detail { display: block; min-height: auto; padding: 22px 20px 18px; break-before: page; }
  .intro, .stripe, .legend { break-inside: avoid-page; break-after: avoid-page; }
  .listhead { margin: 17px 0 5px; break-after: avoid-page; }
  .group > summary { min-height: auto; padding: 8px 0; grid-template-columns: minmax(0, 1fr) 50px 44px; break-after: avoid-page; }
  .group > summary .line { display: none; }
  .group::details-content { content-visibility: visible; }
  .tests { margin-bottom: 8px; padding: 3px 13px; }
  .test { gap: 6px; padding: 8px 0; font-size: 13px; line-height: 1.35; break-inside: avoid-page; }
  .item:has(.bindings) .test { break-after: avoid-page; }
  .bindings li { break-inside: avoid-page; }
  .test .tid { font-size: 12px; width: 48px; }
  .test .status { font-size: 12px; }
  .module-footer { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 3px 14px; break-before: avoid-page; font-size: 13px; margin-top: 17px; }
  .print-verification, .print-back { display: block; }
  .print-back { color: var(--ink); }
}
`
