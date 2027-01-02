/** What each file of a product is, by its folder and by its ending. */

/** A folder of tests or the ending that each language gives to their files. */
const testFile =
  /(?:^|\/)(?:tests?|__tests__|__mocks__|e2e|fixtures?|mocks?|testdata)\/|[._-](?:tests?|specs?|e2e|cy)\.\w+$|(?:^|\/)(?:test_[^/]*|conftest)\.py$|(?<=[a-z\d])(?:Tests?|IT)\.(?:java|kt|cs|php|scala)$/
/** A `vendor` inside the code of the product is a subject, such as who sells something. */
const generatedFile =
  /(?:^|\/)(?:node_modules|generated)\/|^(?!(?:.*\/)?(?:src|app|lib|internal)\/)(?:.*\/)?(?:dist|vendor|build)\/|(?:\.lock|\.lockb|-lock\.\w+|\.(?:min|gen)\.\w+|\.snap|\.map|\.sum)$/i
/** Files that explain the product to a person. */
export const document = /\.(?:md|mdx|rst|adoc|txt|feature)$/i
/** What nobody runs: pictures, fonts and the folders of who develops, such as `.github`. */
const still = /(?:^|\/)\.|\.(?:png|jpe?g|gif|svg|ico|webp|woff2?|ttf|otf|eot|pdf|zip|mp[34])$/i
/** Files that also show or keep data, although Git does not know their functions. */
const template =
  /\.(?:tpl|html?|svelte|astro|jsp|twig|erb|ejs|hbs|cshtml|razor|blade|xml|sql|graphql|proto|scala|dart|swift|[cm]ts|cjs)$/i

/** Languages that Git knows how to read, so that each change says in which function it is. */
export const languages: Readonly<Record<string, string>> = {
  go: 'golang',
  java: 'java',
  kt: 'kotlin',
  php: 'php',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  cs: 'csharp',
  ts: 'axiomscript',
  tsx: 'axiomscript',
  js: 'axiomscript',
  jsx: 'axiomscript',
  mjs: 'axiomscript',
  vue: 'axiomscript',
}

/** Whether the file only checks the product. */
export const isTest = (file: string) => testFile.test(file)
/** Whether a tool wrote the file, or it came from somebody else. */
export const isGenerated = (file: string) => generatedFile.test(file)
/** Whether the file is in a language that has functions and values. */
export const isCode = (file: string) => (file.split('.').at(-1) ?? '') in languages
/** Whether the file reads, shows or keeps data. */
export const hasData = (file: string) => isCode(file) || template.test(file)
/** Whether the file is the product itself, and not what checks it, explains it or was generated. */
export const isProduct = (file: string) =>
  !isTest(file) && !isGenerated(file) && !document.test(file) && !still.test(file)
