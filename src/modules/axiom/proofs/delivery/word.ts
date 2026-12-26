/* A real Office Open XML document, written without any dependency. */
import { esc } from '../../design/html.js'
import { type ArchiveEntry, zipOf } from './archive.js'
import { type Block, ink, type Picture, type ReportDocument } from './document.js'
import { printColors } from './tokens.js'

const office = 'http://schemas.openxmlformats.org'
const relations = `${office}/officeDocument/2006/relationships`
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const wordMain = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
/** Text width of an A4 page with margins of 2 cm, in twentieths of a point and in EMU. */
const pageWidth = 9638
const emuPerPixel = 9525
const maxPicture = { width: 6_120_000, height: 7_200_000 }

/** XML has no way to write most control characters. */
const xml = (text: string) => esc(text.replace(/[^\P{Cc}\t\n\r]|[\ufffe\uffff]/gu, ''))

function run(text: string, properties = ''): string {
  const lines = text
    .split(/\r?\n/)
    .map((line) => `<w:t xml:space="preserve">${xml(line)}</w:t>`)
    .join('<w:br/>')
  return `<w:r>${properties && `<w:rPr>${properties}</w:rPr>`}${lines}</w:r>`
}

const paragraph = (contentXml: string, properties = '') =>
  `<w:p>${properties && `<w:pPr>${properties}</w:pPr>`}${contentXml}</w:p>`

const styled = (style: string, text: string) => paragraph(run(text), `<w:pStyle w:val="${style}"/>`)

function facts(rows: [string, string][]): string {
  const widths = [2600, pageWidth - 2600]
  const cell = (width: number | undefined, contentXml: string) =>
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${contentXml}</w:tc>`
  const edges = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map(
      (edge) => `<w:${edge} w:val="single" w:sz="4" w:space="0" w:color="${printColors.border}"/>`,
    )
    .join('')
  const body = rows
    .map(
      ([label, value]) =>
        `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cell(widths[0], paragraph(run(label, '<w:b/>')))}${cell(widths[1], paragraph(run(value)))}</w:tr>`,
    )
    .join('')
  const grid = widths.map((width) => `<w:gridCol w:w="${width}"/>`).join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="${pageWidth}" w:type="dxa"/><w:tblBorders>${edges}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>${paragraph('')}`
}

/** Fit a picture in the page without changing its proportion. */
function sizeOf({ width, height }: Picture): { cx: number; cy: number } {
  const [x, y] = [width * emuPerPixel, height * emuPerPixel]
  const scale = Math.min(1, maxPicture.width / x, maxPicture.height / y)
  return { cx: Math.max(1, Math.round(x * scale)), cy: Math.max(1, Math.round(y * scale)) }
}

function picture(image: Picture, caption: string, id: number): string {
  const { cx, cy } = sizeOf(image)
  const drawing = `${office}/drawingml/2006`
  const label = `id="${id}" name="Imagem ${id}" descr="${xml(caption)}"`
  const shape = `<pic:pic xmlns:pic="${drawing}/picture"><pic:nvPicPr><pic:cNvPr ${label}/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="image${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`
  const inline = `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr ${label}/><a:graphic xmlns:a="${drawing}/main"><a:graphicData uri="${drawing}/picture">${shape}</a:graphicData></a:graphic></wp:inline>`
  return (
    paragraph(`<w:r><w:drawing>${inline}</w:drawing></w:r>`, '<w:keepNext/>') +
    styled('Caption', caption)
  )
}

interface Written {
  pictures: Picture[]
  /** Each numbered list starts again at 1. */
  lists: number
}

function blockXml(block: Block, written: Written): string {
  switch (block.kind) {
    case 'heading':
      return styled(`Heading${block.level}`, block.text)
    case 'text':
      return paragraph(run(block.text))
    case 'facts':
      return facts(block.rows)
    case 'page':
      return paragraph('<w:r><w:br w:type="page"/></w:r>')
    case 'notice': {
      const { text, surface } = ink[block.tone]
      const shade = `<w:shd w:val="clear" w:color="auto" w:fill="${surface}"/>`
      return paragraph(run(block.text, `<w:b/><w:color w:val="${text}"/>`), shade)
    }
    case 'list': {
      if (block.numbered) written.lists += 1
      const number = block.numbered ? written.lists + 1 : 1
      const properties = `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${number}"/></w:numPr>`
      return block.items.map((item) => paragraph(run(item), properties)).join('')
    }
    case 'picture':
      written.pictures.push(block.picture)
      return picture(block.picture, block.caption, written.pictures.length)
  }
}

const style = (id: string, name: string, bodyXml: string) =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>${bodyXml}</w:style>`

const styles = `${declaration}<w:styles xmlns:w="${office}/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:color w:val="${printColors.body}"/><w:sz w:val="21"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${style('Title', 'Title', '<w:rPr><w:b/><w:sz w:val="40"/></w:rPr>')}${style('Subtitle', 'Subtitle', '<w:rPr><w:color w:val="${printColors.caption}"/><w:sz w:val="22"/></w:rPr>')}${style('Heading1', 'heading 1', '<w:pPr><w:keepNext/><w:spacing w:before="320" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="${printColors.heading}"/><w:sz w:val="30"/></w:rPr>')}${style('Heading2', 'heading 2', '<w:pPr><w:keepNext/><w:spacing w:before="220" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/></w:rPr>')}${style('Caption', 'caption', '<w:rPr><w:color w:val="${printColors.caption}"/><w:sz w:val="18"/></w:rPr>')}</w:styles>`

function numbering(lists: number): string {
  const level = (format: string, text: string) =>
    `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="425" w:hanging="425"/></w:pPr></w:lvl>`
  const numbers = Array.from(
    { length: lists },
    (_, index) =>
      `<w:num w:numId="${index + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`,
  ).join('')
  return `${declaration}<w:numbering xmlns:w="${office}/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0">${level('bullet', '•')}</w:abstractNum><w:abstractNum w:abstractNumId="1">${level('decimal', '%1.')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${numbers}</w:numbering>`
}

const relation = (id: string, type: string, target: string) =>
  `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`
const relationList = (itemsXml: string) =>
  `${declaration}<Relationships xmlns="${office}/package/2006/relationships">${itemsXml}</Relationships>`

const part = (name: string, type: string) => `<Override PartName="/${name}" ContentType="${type}"/>`
const types = `${declaration}<Types xmlns="${office}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>${part('word/document.xml', `${wordMain}.document.main+xml`)}${part('word/styles.xml', `${wordMain}.styles+xml`)}${part('word/numbering.xml', `${wordMain}.numbering+xml`)}${part('docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml')}</Types>`

const core = ({ title, created }: ReportDocument) =>
  `${declaration}<cp:coreProperties xmlns:cp="${office}/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(title)}</dc:title><dc:creator>AXIOM</dc:creator><dc:language>pt-BR</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">${xml(created)}</dcterms:created></cp:coreProperties>`

const imageName = (image: Picture, index: number) =>
  `media/image${index + 1}.${image.mime === 'image/png' ? 'png' : 'jpg'}`

function documentXml(report: ReportDocument, written: Written): string {
  const body = report.blocks.map((block) => blockXml(block, written)).join('')
  return `${declaration}<w:document xmlns:w="${office}/wordprocessingml/2006/main" xmlns:r="${relations}" xmlns:wp="${office}/drawingml/2006/wordprocessingDrawing"><w:body>${styled('Title', report.title)}${styled('Subtitle', report.subtitle)}${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`
}

/** Write the report as a `.docx` file. */
export function wordOf(report: ReportDocument): Buffer {
  const written: Written = { pictures: [], lists: 0 }
  const main = documentXml(report, written)
  const links = [
    relation('styles', `${relations}/styles`, 'styles.xml'),
    relation('numbering', `${relations}/numbering`, 'numbering.xml'),
    ...written.pictures.map((image, index) =>
      relation(`image${index + 1}`, `${relations}/image`, imageName(image, index)),
    ),
  ]
  const root = [
    relation('document', `${relations}/officeDocument`, 'word/document.xml'),
    relation(
      'core',
      `${office}/package/2006/relationships/metadata/core-properties`,
      'docProps/core.xml',
    ),
  ]
  const file = (name: string, text: string): ArchiveEntry => ({ name, body: Buffer.from(text) })
  return zipOf(
    [
      file('[Content_Types].xml', types),
      file('_rels/.rels', relationList(root.join(''))),
      file('docProps/core.xml', core(report)),
      file('word/document.xml', main),
      file('word/_rels/document.xml.rels', relationList(links.join(''))),
      file('word/styles.xml', styles),
      file('word/numbering.xml', numbering(written.lists)),
      ...written.pictures.map((image, index) => ({
        name: `word/${imageName(image, index)}`,
        body: image.body,
      })),
    ],
    new Date(report.created),
  )
}
