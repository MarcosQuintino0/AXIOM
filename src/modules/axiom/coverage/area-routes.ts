/**
 * Routes that a script or a component declares, each one with its complete address. The address of
 * a nested route comes from its parents. When they are not in the file, the route is a doubt.
 */
import { safeLabel } from '../../../context/safety.js'
import { navigationPath } from '../../product-map/inventory/text.js'
import { attribute, literal, readScript, type Script, type Tag, tagAt } from './area-script.js'

export interface FoundRoute {
  path: string
  line: number
  /** The source gives something to draw, so this is a screen in any address. */
  drawn: boolean
  /** Relative address with no parent in the file. It is right only in the main router. */
  loose: boolean
  label: string
  /** Identifier of the route, which is weaker than a label. */
  name: string
}
export interface RouteDoubt {
  /** `parent`: nobody says where the address starts. `pattern`: calculated or not supported. */
  kind: 'parent' | 'pattern'
  shown: string
  line: number
}
export interface RouteReading {
  routes: FoundRoute[]
  doubts: RouteDoubt[]
  /** Some route leaves the rest of its address to another component, such as `/admin/*`. */
  delegates: boolean
}

const emptyReading = (): RouteReading => ({ routes: [], doubts: [], delegates: false })
const calculated = 'endereço calculado'
const rootCall =
  /^(?:createBrowserRouter|createHashRouter|createMemoryRouter|useRoutes|provideRouter|forRoot)$/
const mainFile = /(?:^|\/)app[.-](?:routes|routing)\b[^/]*$/i
const drawn =
  /^(?:components?|Component|element|lazy|loadComponent|loadChildren|children|templateUrl)$/
/** Properties of cookies, requests and server routes, whose `path` is not a screen. */
const foreign =
  /^(?:httpOnly|sameSite|maxAge|expires|domain|hostname|host|port|method|handler|proxy|target)$/
const routeTag = /^(?:(?:[A-Z]\w*)?Route|route)$/
const maxDepth = 40

const withoutRest = (path: string) => path.replace(/\/\*$/, '')
const join = (base: string, part: string) =>
  `${withoutRest(base).replace(/\/+$/, '')}/${part.replace(/^(?:\.\/)+/, '')}`

/** What matches every other address is the page of an error, not a screen. */
const errorPage = /^\/?\*$|\*\*$|(?:^|\/):\w+\(\.\*\)\*?$/

function add(reading: RouteReading, route: FoundRoute) {
  const { path, line } = route
  if (errorPage.test(path)) return
  const plain = path.replaceAll(/(?<=:\w+)\([^()]*\)/g, '')
  if (plain.endsWith('/*')) reading.delegates = true
  const address = navigationPath(withoutRest(plain))
  if (address && !address.includes('*')) reading.routes.push({ ...route, path: address })
  else reading.doubts.push({ kind: 'pattern', shown: safeLabel(path, 80), line })
}

/** Name of the variable that keeps a list, when it is declared right before it. */
function variableOf({ at }: Script, list: number) {
  if (at(list - 1) !== '=') return ''
  for (let index = list - 2; index > list - 14; index -= 1)
    if (/^(?:const|let|var)$/.test(at(index))) return at(index + 1)
  return ''
}

/** Lists given by name to the main router. */
const rootNames = ({ at, tokens }: Script) =>
  new Set(
    tokens.flatMap(({ value }, index) =>
      rootCall.test(value) && at(index + 1) === '(' ? [at(index + 2)] : [],
    ),
  )

/** Reads the routes written as objects, such as the ones of Vue, Angular and React Router. */
class ObjectRoutes {
  private readonly roots: ReadonlySet<string>
  constructor(
    private readonly script: Script,
    private readonly path: string,
    private readonly reading: RouteReading,
  ) {
    this.roots = rootNames(script)
  }

  private isMainList(list: number) {
    const { at } = this.script
    if (at(list - 1) === '(') return rootCall.test(at(list - 2))
    const name = variableOf(this.script, list)
    return this.roots.has(name) || (mainFile.test(this.path) && /^(?:app)?routes$/i.test(name))
  }

  private isNested(list: number) {
    const { at, nameAt } = this.script
    return at(list - 1) === ':' && /^(?:children|routes)$/.test(nameAt(list - 2))
  }

  /** Address where the routes of a list start, or undefined when the file does not say it. */
  private baseOf(object: number, depth = 0): string | undefined {
    const { at, around, propertiesOf } = this.script
    const list = around[object] ?? -1
    if (at(list) !== '[' || depth > maxDepth) return undefined
    if (!this.isNested(list)) return this.isMainList(list) ? '' : undefined
    const parent = around[list] ?? -1
    const position = propertiesOf(parent).get('path')
    if (position === undefined) return this.baseOf(parent, depth + 1)
    const own = literal(at(position))
    if (own === undefined || own.startsWith('/')) return own
    const base = this.baseOf(parent, depth + 1)
    return base === undefined ? undefined : join(base, own)
  }

  /** Complete text of a property. A text that the script joins to another one is not a name. */
  private textAt(position = -1) {
    const { at } = this.script
    return /^[,}]$/.test(at(position + 1)) ? (literal(at(position)) ?? '') : ''
  }
  /** Name for people, in the route or in the data that goes with it. */
  private labelOf(properties: ReadonlyMap<string, number>) {
    const { at, propertiesOf } = this.script
    const inner = ['meta', 'data', 'handle'].flatMap((name) => {
      const position = properties.get(name) ?? -1
      return at(position) === '{' ? [propertiesOf(position)] : []
    })
    const names = ['label', 'title', 'titulo', 'nome', 'breadcrumb']
    const texts = [properties, ...inner].flatMap((group) =>
      names.map((name) => this.textAt(group.get(name))),
    )
    return texts.find(Boolean) ?? ''
  }

  /** Read the object that has the property `path` at this position. */
  read(index: number) {
    const { script, reading } = this
    const { at, propertiesOf } = script
    const object = script.around[index] ?? -1
    if (at(object) !== '{' || !/^[,{]$/.test(at(index - 1))) return
    const properties = propertiesOf(object)
    const names = [...properties.keys()]
    if (names.some((name) => foreign.test(name))) return
    const shows = names.some((name) => drawn.test(name))
    const line = script.lineAt(index)
    const value = literal(at(index + 2))
    if (value === undefined || !/^[,}]$/.test(at(index + 3))) {
      if (shows && this.isListed(object))
        reading.doubts.push({ kind: 'pattern', shown: calculated, line })
      return
    }
    const label = this.labelOf(properties)
    const route = { line, label, name: this.textAt(properties.get('name')), loose: false }
    if (value.startsWith('/')) add(reading, { ...route, path: value, drawn: shows })
    // Many other things have a relative path. Only something to draw makes it a route.
    else if (shows && !errorPage.test(value))
      this.relative(object, { ...route, path: value, drawn: true })
  }

  private isListed(object: number) {
    return this.script.at(this.script.around[object] ?? -1) === '['
  }

  private relative(object: number, route: FoundRoute) {
    const { path, line } = route
    const base = this.script.balanced ? this.baseOf(object) : undefined
    if (base !== undefined) add(this.reading, { ...route, path: join(base, path) })
    else this.reading.doubts.push({ kind: 'parent', shown: safeLabel(path, 80), line })
  }
}

interface Parent {
  base: string | undefined
  loose: boolean
}
/** Relative addresses stay apart until every tag of the file is closed. */
interface TagReading {
  sure: RouteReading
  relative: RouteReading
}

/** Read one tag and return where the routes inside it start. */
function tagRoute(script: Script, tag: Tag, parent: Parent, reading: TagReading): Parent {
  const position = tag.attributes.get('path')
  if (position === undefined) return parent
  const value = attribute(script, position)
  const line = script.lineAt(position)
  const doubt = (kind: RouteDoubt['kind'], shown: string) => {
    reading.sure.doubts.push({ kind, shown: safeLabel(shown, 80), line })
    return { base: undefined, loose: false }
  }
  if (value === undefined) return doubt('pattern', calculated)
  const found = { line, drawn: true, label: '', name: '' }
  if (value.startsWith('/')) {
    add(reading.sure, { ...found, path: value, loose: false })
    return { base: value, loose: false }
  }
  if (errorPage.test(value)) return parent
  if (parent.base === undefined) return doubt('parent', value)
  const path = join(parent.base, value)
  add(reading.relative, { ...found, path, loose: parent.loose })
  return { base: path, loose: parent.loose }
}

/** A generic type, such as `Array<Route>`, is not a tag. */
const isType = (before: string) => /^[\w$]+$/.test(before) && before !== 'return'
const opensRoute = ({ at }: Script, index: number) =>
  at(index) === '<' && routeTag.test(at(index + 1)) && !isType(at(index - 1))
const closesRoute = ({ at }: Script, index: number) =>
  at(index) === '<' && at(index + 1) === '/' && routeTag.test(at(index + 2))

/** Read every tag in order. The answer is false when some tag was open or lost. */
function readTags(script: Script, reading: TagReading) {
  const parents: Parent[] = []
  let broken = false
  for (let index = 0; index < script.tokens.length; index += 1) {
    if (closesRoute(script, index)) broken ||= !parents.pop()
    if (!opensRoute(script, index)) continue
    const tag = tagAt(script, index + 1)
    broken ||= !tag
    if (!tag) continue
    const parent = parents.at(-1) ?? { base: '', loose: true }
    const next = tagRoute(script, tag, parent, reading)
    if (!tag.alone) parents.push(next)
    index = tag.end
  }
  return !broken && !parents.length
}

function tagRoutes(script: Script, sure: RouteReading) {
  const relative = emptyReading()
  const complete = readTags(script, { sure, relative })
  sure.doubts.push(...relative.doubts)
  sure.delegates ||= relative.delegates
  // With an open or lost tag, nobody knows the parent of a relative address.
  if (complete) sure.routes.push(...relative.routes)
  else
    sure.doubts.push(
      ...relative.routes.map(({ path, line }) => ({ kind: 'parent', shown: path, line }) as const),
    )
}

/** Read the routes of one file without running it. */
export function readRoutes(content: string, path: string): RouteReading {
  const script = readScript(content)
  const reading = emptyReading()
  const objects = new ObjectRoutes(script, path, reading)
  for (const index of script.tokens.keys())
    if (script.nameAt(index) === 'path' && script.at(index + 1) === ':') objects.read(index)
  tagRoutes(script, reading)
  return reading
}
