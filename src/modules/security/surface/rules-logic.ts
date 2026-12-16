import { injectionRules, type SinkRule, USER_INPUT } from './rules.js'
import type { Lang } from './types.js'

const SRC: readonly Lang[] = ['js', 'py', 'java', 'go', 'php', 'rb', 'cs']
const MONEY_WORDS =
  'price|amount|total|subtotal|balance|credit|discount|coupon|voucher|refund|quantity|qty|stock|inventory|gift|cashback|fee|tax|payout|points|limit|remaining'

/** Authentication, session, crypto and transport signals. */
const authRules: readonly SinkRule[] = [
  {
    kind: 'jwt',
    label: 'verificação ou decodificação de token',
    weight: 4,
    langs: SRC,
    rx: /(?:jwt\.(?:verify|decode|sign)|jsonwebtoken|PyJWT|jwt\.decode|verify_signature['"]?\s*[:=]\s*False|algorithms?\s*[:=]|alg['"]?\s*[:=]\s*['"]none|ParseUnverified|JwtSecurityToken|ignoreExpiration|\bkid\b|jwks|HS256|RS256)/i,
  },
  {
    kind: 'auth-flow',
    label: 'fluxo de senha, convite, código ou segundo fator',
    weight: 3,
    langs: SRC,
    rx: /\b(?:reset|invite|invitation|magic|otp|mfa|totp|2fa|two_?factor|verification|confirm(?:ation)?|activation)[_\w]{0,12}(?:token|code|link|secret)\b/i,
  },
  {
    kind: 'auth-flow',
    label: 'login, logout ou troca de credencial',
    weight: 2,
    langs: SRC,
    rx: /(?:\/(?:login|logout|signin|signup|register|forgot|reset|password|token|refresh|authorize|callback)\b|def\s+(?:login|logout|register|reset_password)\b|function\s+(?:login|register|resetPassword)\b)/i,
  },
  {
    kind: 'client-identity',
    label: 'identidade, papel ou tenant vindos do cliente',
    weight: 4,
    langs: SRC,
    rx: /(?:req\.(?:body|query|headers|params)|request\.(?:json|args|headers|form|data|POST|GET)|\$_(?:GET|POST|REQUEST)|c\.(?:Query|PostForm|GetHeader))[\w.[\]'"()]{0,30}(?:role|admin|is_?admin|tenant\w*|org\w*|account\w*|user_?id|owner\w*|company\w*|permission\w*|plan)\b/i,
  },
  {
    kind: 'object-lookup',
    label: 'busca de objeto por id informado pelo cliente',
    weight: 3,
    langs: SRC,
    rx: /(?:findById|findByPk|findOne|findUnique|find_by_id|\.get\(\s*(?:id|pk)\s*=|objects\.get\(|getById|get_object_or_404|\.First\(|\.find\(\s*(?:req|request)\.|WHERE\s+id\s*=\s*(?:\$\{|%s|\?|\$\d))/i,
    boost: USER_INPUT,
  },
  {
    kind: 'crypto',
    label: 'criptografia ou aleatoriedade fraca',
    weight: 3,
    langs: SRC,
    rx: /(?:createHash\(\s*['"](?:md5|sha1)|\bmd5\(|\bsha1\(|hashlib\.(?:md5|sha1)|MessageDigest\.getInstance\(\s*"(?:MD5|SHA-?1)|Math\.random\(|random\.(?:random|randint|choice)\(|\brand\(|mt_rand|createCipher\(|\bDES\b|\bRC4\b|\bECB\b|AES\/ECB|rejectUnauthorized\s*:\s*false|verify\s*=\s*False|InsecureSkipVerify|CURLOPT_SSL_VERIFYPEER\s*,\s*(?:false|0)|NODE_TLS_REJECT_UNAUTHORIZED)/i,
  },
  {
    kind: 'crypto',
    label: 'comparação de segredo, assinatura ou token com igualdade simples',
    weight: 3,
    langs: SRC,
    rx: /\b(?:signature|hmac|digest|token|secret|api_?key|password|otp|code)\w*\s*(?:===?|!==?)\s*[\w.'"(]/i,
    not: /(?:typeof|undefined|null|\.length|=>|^\s*(?:\/\/|#))/,
  },
  {
    kind: 'cookie',
    label: 'cookie ou sessão (conferir HttpOnly, Secure e SameSite)',
    weight: 2,
    langs: SRC,
    rx: /(?:\.cookie\(|set_cookie\(|setcookie\(|Set-Cookie|session\(\s*\{|SESSION_COOKIE|cookie\s*:\s*\{|new Cookie\(|http\.SetCookie|HttpCookie)/i,
  },
  {
    kind: 'cors',
    label: 'política de CORS',
    weight: 3,
    langs: [...SRC, 'config'],
    rx: /(?:cors\(|Access-Control-Allow-(?:Origin|Credentials)|allow_origins|allow_credentials|CORS_ORIGIN|CORS_ALLOW|origin\s*:\s*(?:true|['"]\*['"]|\(|req)|AllowAnyOrigin|setAllowedOrigins|allowedOrigins)/i,
  },
  {
    kind: 'forwarded',
    label: 'IP, host ou protocolo vindos de cabeçalho do cliente',
    weight: 3,
    langs: [...SRC, 'config'],
    rx: /(?:x-forwarded-(?:for|host|proto|prefix)|x-real-ip|x-original-url|x-rewrite-url|x-http-method-override|trust\s*proxy|trusted_proxies|REMOTE_ADDR|req\.ips?\b|get_client_ip|ForwardedHeaders|forwarded-allow-ips)/i,
  },
  {
    kind: 'upload',
    label: 'tratamento de upload',
    weight: 4,
    langs: SRC,
    rx: /(?:multer\(|formidable|busboy|multiparty|request\.files|\$_FILES|move_uploaded_file|MultipartFile|UploadFile|FileUpload|\.originalname|\.mimetype|content_type|\.save\(\s*(?:os\.path|path)|ImageMagick|sharp\(|PIL\.Image|FormFile\()/,
  },
  {
    kind: 'webhook',
    label: 'webhook, assinatura de evento ou callback',
    weight: 3,
    langs: SRC,
    rx: /(?:webhook|x-signature|x-hub-signature|stripe-signature|constructEvent|verify_signature|hmac\.(?:new|compare)|createHmac|timingSafeEqual|compare_digest)/i,
  },
  {
    kind: 'cache',
    label: 'cache de resposta ou de permissão',
    weight: 3,
    langs: SRC,
    rx: /(?:memoize|lru_cache|@cache|cacheable|redis\.(?:get|set|setex)|\.setex\(|cache-control|apicache|node-cache|\bcache\.(?:get|set|put|wrap)|\bCache\.|stale-while)/i,
    not: /(?:no-store|^\s*(?:\/\/|#)|\bimport\b|require\()/,
  },
]

/** Business rules: money, quantities, state machines and request-dependent invariants. */
const logicRules: readonly SinkRule[] = [
  {
    kind: 'money',
    label: 'cálculo ou atualização de valor, saldo ou quantidade',
    weight: 3,
    langs: SRC,
    rx: new RegExp(
      '\\b(?:' + MONEY_WORDS + ')\\w*\\s*(?:\\+=|-=|\\*=|\\/=|=(?!=)|:)\\s*[^\\n]{0,60}[-+*\\/]',
      'i',
    ),
    not: /(?:^\s*(?:\/\/|#|\*)|=>|\bconst\s+\w+\s*:\s*\w|interface\b|\btype\b)/,
  },
  {
    kind: 'money',
    label: 'valor numérico lido do cliente sem validação visível',
    weight: 4,
    langs: SRC,
    rx: new RegExp(
      '\\b(?:' +
        MONEY_WORDS +
        ')\\w*\\s*[:=]\\s*(?:Number|parseFloat|parseInt|float|int|Decimal|BigDecimal)?\\(?\\s*(?:req|request|body|params|args|data|input)\\b',
      'i',
    ),
  },
  {
    kind: 'state',
    label: 'transição ou atribuição de estado',
    weight: 3,
    langs: SRC,
    rx: /\b(?:status|state|stage|step|phase)\w*\s*(?:=|:|=>)\s*['"`](?:paid|pending|shipped|approved|refunded|cancel\w*|completed?|confirmed|active|verified|delivered|closed|open|draft|published|paid_out|failed|expired|used|redeemed|accepted|rejected)['"`]|\b(?:transition|can_?transition|nextState|next_state|setStatus|set_status|advance|stateMachine)\b/i,
  },
  {
    kind: 'time',
    label: 'janela de tempo, expiração ou data comparada',
    weight: 2,
    langs: SRC,
    rx: /\b(?:expires?_?(?:at|in|on)?|valid_?(?:until|to|from)|ttl|expir\w+|not_?before|deadline|starts?_?at|ends?_?at|cooldown|trial)\w*\s*(?:[<>]=?|===?|\+=?|-=?|=)\s*[\w.(]/i,
    not: /(?:^\s*(?:\/\/|#|\*)|import\b)/,
  },
  {
    kind: 'limit',
    label: 'limite, cota ou contador de uso',
    weight: 2,
    langs: SRC,
    rx: /\b(?:max_?uses?|usage_?limit|uses_?left|redeem\w*|attempts?|retries|rate_?limit\w*|quota|per_?user|limit_?per|max_?\w+_?per)\b\s*(?:[<>]=?|===?|\+\+|\+=|-=|=)/i,
  },
  {
    kind: 'authz',
    label: 'verificação de permissão ou dono (conferir se cobre todos os caminhos)',
    weight: 2,
    langs: SRC,
    rx: /(?:is_?admin|isAdmin|hasRole|has_role|has_perm|can\(|\bcan_\w+\(|authorize\(|check_?permission|require_?(?:role|admin|permission)|owner_?id\s*(?:===?|!==?)|\.owner\s*(?:===?|!==?)|tenant_?id\s*(?:===?|!==?)|belongs_to|current_user)/,
  },
  {
    kind: 'csv',
    label: 'exportação de planilha ou relatório',
    weight: 2,
    langs: SRC,
    rx: /(?:csv\.writer|toCsv|to_csv|json2csv|text\/csv|createObjectCSV|fputcsv|\.xlsx|exceljs|openpyxl|pdfkit|reportlab|\bexport\b[^\n]{0,20}(?:csv|xlsx|pdf))/i,
  },
]

/** Misconfiguration signals, mostly in settings files. */
const configRules: readonly SinkRule[] = [
  {
    kind: 'config',
    label: 'modo de depuração ou configuração permissiva',
    weight: 3,
    langs: [...SRC, 'config'],
    rx: /(?:\bDEBUG\s*=\s*True|debug\s*[:=]\s*true|app\.run\([^)]*debug\s*=\s*True|ALLOWED_HOSTS\s*=\s*\[\s*['"]\*|csrf_exempt|WTF_CSRF_ENABLED\s*=\s*False|SECURE_SSL_REDIRECT\s*=\s*False|introspection\s*:\s*true|playground\s*:\s*true|expose_php|AllowOverride\s+All|X-Powered-By|\bsecure\s*:\s*false|httpOnly\s*:\s*false|sameSite\s*:\s*['"]?none|actuator|swagger-ui|\/debug|\/phpinfo|\/console\b)/i,
  },
  {
    kind: 'config',
    label: 'serviço ou porta exposta sem restrição',
    weight: 2,
    langs: ['config'],
    rx: /(?:0\.0\.0\.0|privileged\s*:\s*true|network_mode\s*:\s*['"]?host|USER\s+root|--no-sandbox|cap_add)/,
  },
]

/** Hard-coded credentials and tokens. Values are masked before they reach any output. */
const secretRules: readonly SinkRule[] = [
  {
    kind: 'secret',
    label: 'segredo ou credencial no código',
    weight: 4,
    rx: /(?:\b(?:secret|passw(?:or)?d|senha|api[_-]?key|apikey|token|private[_-]?key|credential|client_secret|access_key|auth_?key|signing_?key|salt)\w*['"]?\s*[:=]\s*['"][^'"\s$<{][^'"\s]{7,}['"]|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{20,}|\b(?:sk|rk)_live_[A-Za-z0-9]{10,}|\bxox[abprs]-[A-Za-z0-9-]{10,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{4,}|:\/\/[^\s:@/]+:[^\s:@/]{4,}@)/i,
    not: /(?:process\.env|os\.environ|getenv|ENV\[|example|changeme|placeholder|your[_-]|xxxx|<[a-z_]+>|\$\{|%\(|\bnull\b|YOUR_)/i,
  },
]

/** Protective controls. They carry no risk and help the reader recognise safe shapes. */
const controlRules: readonly SinkRule[] = [
  {
    kind: 'control',
    label: 'helmet',
    weight: 0,
    rx: /\bhelmet\(|SecurityMiddleware|SecurityHeaders/,
  },
  {
    kind: 'control',
    label: 'csrf',
    weight: 0,
    rx: /\bcsurf\b|csrf_?token|CsrfViewMiddleware|CSRFProtect|@csrf|VerifyCsrfToken|antiforgery/i,
  },
  {
    kind: 'control',
    label: 'rate-limit',
    weight: 0,
    rx: /rate-?limit|express-slow-down|slowapi|@Throttle|throttle_classes|RateLimiter|limiter\./i,
  },
  {
    kind: 'control',
    label: 'validação de entrada',
    weight: 0,
    rx: /\b(?:zod|joi|yup|ajv|class-validator|express-validator|pydantic|marshmallow|cerberus|BeanValidation|@Valid\b|Valid\(|validator\.v10)\b/,
  },
  {
    kind: 'control',
    label: 'consulta parametrizada',
    weight: 0,
    rx: /(?:\$\d+\b[^\n]{0,60},\s*\[|\bprepare(?:d)?\(|:[a-z_]+\s*(?:,|\)|\s)[^\n]{0,30}\{\s*[a-z_]+\s*:|\bbindParam|\bsetString\(|PreparedStatement|cursor\.execute\([^,\n]+,\s*[[(])/,
  },
  {
    kind: 'control',
    label: 'hash de senha forte',
    weight: 0,
    rx: /\b(?:bcrypt|argon2|scrypt|pbkdf2|PasswordHasher|BCryptPasswordEncoder)\b/i,
  },
  {
    kind: 'control',
    label: 'lista de permitidos',
    weight: 0,
    rx: /\b(?:allow_?list|whitelist|ALLOWED_\w+|allowedHosts|safe_?join|secure_filename|realpath|path\.normalize|startsWith\(\s*(?:base|root|dir))/i,
  },
  {
    kind: 'control',
    label: 'transação ou trava',
    weight: 0,
    rx: /(?:\bFOR\s+UPDATE\b|select_for_update|\$inc\b|\bF\(['"]|transaction\(|\.transaction\b|BEGIN\b|\bmutex\b|\block\(|sequelize\.transaction|with_lock|optimistic|\bversion\s*=\s*version\s*\+)/i,
  },
]

export const allRules: readonly SinkRule[] = [
  ...injectionRules,
  ...authRules,
  ...logicRules,
  ...configRules,
  ...secretRules,
  ...controlRules,
]
