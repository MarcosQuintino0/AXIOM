import type { Lang } from './types.js'

/** One line-level signal. Rules are generic: they describe code shapes, never a particular product. */
export interface SinkRule {
  kind: string
  label: string
  rx: RegExp
  weight: number
  langs?: readonly Lang[]
  /** Lines that match this are safe shapes (literals, placeholders) and are ignored. */
  not?: RegExp
  /** Adds two points when the same line also reads request data. */
  boost?: RegExp
}

export const USER_INPUT =
  /(\breq\.|\brequest\.|\bctx\.|\$_(?:GET|POST|REQUEST|FILES|COOKIE|SERVER)|\bparams\b|\.query\b|\.body\b|\bformData|\bargs\[|r\.URL|r\.Form|c\.(?:Query|Param)|getParameter|@RequestParam|@PathVariable|@RequestBody|\binput\b|\bpayload\b)/

const JS: readonly Lang[] = ['js']
const PY: readonly Lang[] = ['py']
const SRC: readonly Lang[] = ['js', 'py', 'java', 'go', 'php', 'rb', 'cs']

export const injectionRules: readonly SinkRule[] = [
  {
    kind: 'sql',
    label: 'consulta SQL montada por texto',
    weight: 4,
    langs: SRC,
    boost: USER_INPUT,
    rx: /\b(?:select|insert\s+into|update|delete\s+from)\b[^;\n]{0,160}(?:\$\{|['"`]\s*\+\s*[\w(]|%s|\{\w+\}|\.format\(|%\s*\()/i,
    not: /(?:console\.|logger\.|log\.|print|\/\/|#\s)/,
  },
  {
    kind: 'sql',
    label: 'execução SQL com texto dinâmico',
    weight: 4,
    langs: SRC,
    boost: USER_INPUT,
    rx: /\.(?:query|execute|executemany|executescript|raw|exec|prepareStatement|createQuery|createNativeQuery|queryRawUnsafe|executeRawUnsafe|Exec|Query|QueryRow|QueryContext|ExecContext)\(\s*(?:f['"]|`[^`\n]*\$\{|['"][^'"\n]*['"]\s*(?:\+|%|\.format)|\w+\s*\+)/,
  },
  {
    kind: 'sql',
    label: 'ORDER BY ou LIMIT com valor dinâmico',
    weight: 3,
    langs: SRC,
    boost: USER_INPUT,
    rx: /\b(?:order\s+by|group\s+by)\b\s*['"`]?\s*(?:\$\{|\+\s*\w|%s|\{\w)|\b(?:limit|offset)\s+['"`]\s*(?:\+|\$\{)|\b(?:limit|offset)\s+(?:\$\{|%s|%d|\{\w)/i,
  },
  {
    kind: 'nosql',
    label: 'filtro NoSQL a partir da requisição',
    weight: 4,
    langs: [...JS, ...PY],
    rx: /\b(?:find|findOne|findOneAndUpdate|updateOne|updateMany|deleteOne|deleteMany|aggregate|countDocuments)\(\s*(?:req\.(?:body|query|params)|request\.(?:json|args|form|data)|\{[^}\n]*(?:req\.|request\.))|\$where|\$regex\s*:\s*(?:req|request)/,
  },
  {
    kind: 'template',
    label: 'renderização de template com texto dinâmico',
    weight: 4,
    langs: SRC,
    rx: /(?:render_template_string|Template\(|Handlebars\.compile|ejs\.render\(|pug\.render|nunjucks\.renderString|ERB\.new|Mustache\.render|Environment\([^)]*autoescape\s*=\s*False|\{\{\{|\|\s*safe\b|autoescape\s*[:=]\s*(?:false|False)|SpEL|ExpressionParser)/,
  },
  {
    kind: 'exec',
    label: 'execução de comando ou código',
    weight: 5,
    langs: SRC,
    boost: USER_INPUT,
    rx: /(?:\bchild_process\b|(?<![.\w])(?:exec|execSync|execFile|execFileSync)\(|\bchild_process\.\w+\(|\bcp\.(?:exec|spawn)\w*\(|\bspawn(?:Sync)?\([^)]*shell|\bos\.system\(|\bos\.popen\(|subprocess\.\w+\([^)]*shell\s*=\s*True|Runtime\.getRuntime\(\)\.exec|ProcessBuilder|(?<![.\w])eval\(|new Function\(|\bvm\.run\w*|shell_exec|passthru\(|(?<![.\w])system\(|proc_open|popen\(|exec\.Command\(\s*['"](?:sh|bash|cmd)|Kernel\.system|`[^`\n]*#\{)/,
    not: /(?:\.exec\(\s*['"`/]|regex|RegExp|\.test\(|\.match\(|cursor\.exec|session\.exec|db\.exec|\.exec\(\)|conn\.exec)/,
  },
  {
    kind: 'path',
    label: 'caminho de arquivo montado com dado do usuário',
    weight: 4,
    langs: SRC,
    boost: USER_INPUT,
    rx: /(?:readFile\w*|createReadStream|createWriteStream|writeFile\w*|sendFile|res\.download|unlink\w*|rmSync|\bopen|fopen|file_get_contents|include(?:_once)?|require(?:_once)?|path\.(?:join|resolve)|os\.path\.join|send_file|send_from_directory|FileInputStream|Files\.(?:read|write|copy)\w*|os\.Open|ioutil\.ReadFile|File\.(?:read|open))\s*\([^)]*(?:req\.|request\.|params|\.query|\.body|\$_|filename|fileName|\buser\w*)/,
    not: /(?:__dirname\s*,\s*['"][^'"]*['"]\s*\)|^\s*(?:\/\/|#))/,
  },
  {
    kind: 'path',
    label: 'extração de arquivo compactado (zip slip)',
    weight: 3,
    langs: SRC,
    rx: /(?:extractall|extractTo|AdmZip|unzipper|tar\.x\(|tar\.extract|ZipInputStream|ZipFile\(|zipfile\.|ZipEntry|archive\/zip|\bunzip\b)/,
  },
  {
    kind: 'ssrf',
    label: 'requisição HTTP a partir do servidor com URL dinâmica',
    weight: 4,
    langs: SRC,
    boost: USER_INPUT,
    rx: /\b(?:fetch|axios(?:\.\w+)?|got(?:\.\w+)?|needle|superagent|http\.get|https\.get|http\.request|urlopen|requests\.(?:get|post|put|head|request)|httpx\.\w+|HttpClient|RestTemplate|WebClient|http\.(?:Get|Post|NewRequest)|curl_exec|file_get_contents|URI\.open)\(\s*(?!['"`][^'"`$\n]*['"`]\s*[,)])[\w`$({[]/,
    not: /(?:\bimport\b|\bfunction\b|\bclass\b|^\s*(?:\/\/|#|\*)|=>\s*\{?\s*$|fetch\(\s*['"`]\/)/,
  },
  {
    kind: 'ssrf',
    label: 'URL, webhook ou callback recebido do cliente',
    weight: 3,
    langs: SRC,
    rx: /\b(?:webhook|callback|redirect|return|next|target|dest|proxy|fetch|image|avatar|feed|link)_?(?:url|uri|link|to)?\b\s*[:=]\s*(?:req\.|request\.|params|body|\$_|args)/i,
  },
  {
    kind: 'deserialization',
    label: 'desserialização insegura',
    weight: 5,
    langs: SRC,
    rx: /(?:pickle\.loads?|cPickle|marshal\.loads|yaml\.(?:load|unsafe_load)\((?![^)]*SafeLoader)|jsonpickle|unserialize\(|ObjectInputStream|readObject\(|XMLDecoder|node-serialize|serialize-javascript|funcster|Marshal\.load|YAML\.load\b|BinaryFormatter|TypeNameHandling|enableDefaultTyping|gob\.NewDecoder)/,
  },
  {
    kind: 'xxe',
    label: 'leitor XML com entidades externas',
    weight: 3,
    langs: SRC,
    rx: /(?:DocumentBuilderFactory|SAXParserFactory|XMLInputFactory|libxmljs|noent\s*:\s*true|lxml\.etree|etree\.parse|xml\.sax|parseXml|simplexml_load|DOMDocument|XmlReader|XmlDocument|loadXML)/,
  },
  {
    kind: 'redirect',
    label: 'redirecionamento com destino dinâmico',
    weight: 3,
    langs: SRC,
    boost: USER_INPUT,
    rx: /(?:res\.redirect\(|\bredirect\(|sendRedirect\(|header\(\s*['"]Location|http\.Redirect\(|redirect_to\b|RedirectResponse\(|HttpResponseRedirect\(|setHeader\(\s*['"]Location|location\.(?:href|assign|replace)\s*[=(]|window\.open\()/i,
    not: /(?:redirect\(\s*['"`]\/[\w/-]*['"`]\s*\)|redirect\(\s*['"`]\w+:)/,
  },
  {
    kind: 'xss',
    label: 'HTML montado ou inserido sem escape',
    weight: 4,
    langs: SRC,
    boost: USER_INPUT,
    rx: /(?:\.innerHTML\s*[+=]|\.outerHTML\s*=|insertAdjacentHTML|document\.write\(|dangerouslySetInnerHTML|v-html|\[innerHTML\]|bypassSecurityTrust|\$sce\.trustAs|mark_safe\(|\bMarkup\(|\{\{\s*[^}]*\|\s*safe|\$\([^)]*\)\.html\(|\.html\(\s*(?:req|data|res|resp)|Html\.Raw|res\.(?:send|write|end)\(\s*['"`]<)/,
    not: /innerHTML\s*=\s*['"`]\s*['"`]/,
  },
  {
    kind: 'proto',
    label: 'mescla de objetos com dados da requisição (poluição de protótipo)',
    weight: 4,
    langs: JS,
    rx: /(?:Object\.assign\([^)]*(?:req\.|body|params)|\b_\.(?:merge|mergeWith|defaultsDeep|extend|set|setWith|zipObjectDeep)\(|(?<![.\w])(?:merge|defaultsDeep|deepmerge|deepExtend)\([^)]*(?:req\.|body|input|payload)|\$\.extend\(\s*true|deepmerge|__proto__|constructor\.prototype)/,
  },
  {
    kind: 'massassign',
    label: 'atribuição em massa a partir do corpo da requisição',
    weight: 4,
    langs: SRC,
    rx: /(?:(?:create|update|insert|build|set|assign|save|findOneAndUpdate|updateOne|updateMany|bulkCreate)\w*\(\s*(?:\{\s*\.\.\.)?\s*(?:req\.body|request\.(?:json|data|POST)|body\b)|\*\*request\.(?:data|json|POST)|\.\.\.req\.body|Object\.assign\(\s*\w+\s*,\s*(?:req\.body|body)|\bfill\(\s*\$request->all|\bupdate\(\s*\$request->all|model_validate\(|\*\*payload|\*\*data\b)/,
  },
  {
    kind: 'regex',
    label: 'expressão regular montada com dado do usuário',
    weight: 2,
    langs: SRC,
    rx: /(?:new RegExp\(\s*(?:req|request|params|body|query|input)|re\.(?:compile|match|search|findall)\(\s*(?:request|req|f['"])|Pattern\.compile\(\s*(?:req|request|input))/,
  },
]
