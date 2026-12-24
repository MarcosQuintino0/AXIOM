import { dark, light } from './tokens.js'

const passLeg = 'M1 16.500H7.100L10.600 21.600 17.200 3H23L13.400 29H8.400Z'
const rightLeg = 'M23.800 5.170 32.600 29H26.800L20.900 13.030Z'
const letters =
  '<path d="M1.700 21 10 2.500 18.300 21"/><path d="M27 1.500 41 21M41 1.500 27 21"/><path d="M50 1.500V21"/><circle cx="68.500" cy="11.250" r="8.600"/><path d="M87 21V4.500l8.500 11 8.500-11V21"/>'

const sized = (height: number, ratio: number) =>
  `width="${(height * ratio).toFixed(1)}" height="${height}"`

/** The AXIOM symbol. It is decorative: place a name or an accessible label next to it. */
export function mark(height: number) {
  return `<svg class="mark" ${sized(height, 33.6 / 32)} viewBox="0 0 33.6 32" aria-hidden="true"><path d="${passLeg}" fill="var(--action)"/><path d="${rightLeg}" fill="var(--text)"/></svg>`
}

/** The AXIOM name drawn as paths, announced as an image named AXIOM. */
export function wordmark(height: number) {
  return `<svg class="wordmark" ${sized(height, 106 / 22.5)} viewBox="0 0 106 22.5" role="img" aria-label="AXIOM" fill="none" stroke="var(--text)" stroke-width="3.3">${letters}</svg>`
}

/** Tab icon. A standalone image cannot read page variables, so it embeds the token values. */
export const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 33.6 32"><style>.a{fill:${light.action}}.b{fill:${light.text}}@media(prefers-color-scheme:dark){.a{fill:${dark.action}}.b{fill:${dark.text}}}</style><path class="a" d="${passLeg}"/><path class="b" d="${rightLeg}"/></svg>`
