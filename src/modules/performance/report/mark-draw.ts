import type { Page } from 'playwright'

import type { Drawing, Gray } from './mark-layout.js'

const FAMILY = '"Segoe UI", system-ui, sans-serif'

/** Decode a print in the page: brightness of every pixel and the width of the text. */
export async function inspectPrint(
  page: Page,
  input: { dados: string; texto: string; fonte: number },
): Promise<{ gray: Gray; textWidth: number }> {
  const found = await page.evaluate(
    async ({ dados, texto, fonte, family }) => {
      const image = new Image()
      image.src = dados
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
      let binary = ''
      for (let at = 0; at < data.length; at += 4)
        binary += String.fromCharCode((data[at]! * 3 + data[at + 1]! * 6 + data[at + 2]!) / 10)
      context.font = `600 ${fonte}px ${family}`
      return {
        largura: canvas.width,
        altura: canvas.height,
        pixels: btoa(binary),
        textWidth: context.measureText(texto).width,
      }
    },
    { ...input, family: FAMILY },
  )
  const { largura, altura, textWidth } = found
  return { gray: { largura, altura, pixels: Buffer.from(found.pixels, 'base64') }, textWidth }
}

/** Paint the print with the circle and text; the result is a PNG data URI. */
export function paintPrint(
  page: Page,
  input: { dados: string; texto: string; cor: string; drawing: Drawing },
): Promise<string> {
  return page.evaluate(
    async ({ dados, texto, cor, drawing, family }) => {
      const image = new Image()
      image.src = dados
      await image.decode()
      const { margem, elipse, curva, fonte, traco } = drawing
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth + margem.esquerda + margem.direita
      canvas.height = image.naturalHeight + margem.topo + margem.base
      const context = canvas.getContext('2d')!
      // The added margin repeats the color of the bottom corner of the print.
      context.drawImage(image, 1, image.naturalHeight - 2, 1, 1, 0, 0, canvas.width, canvas.height)
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data
      context.drawImage(image, margem.esquerda, margem.topo)
      context.translate(margem.esquerda, margem.topo)
      context.strokeStyle = context.fillStyle = cor
      context.lineWidth = traco
      context.lineCap = 'round'
      context.beginPath()
      context.ellipse(elipse.cx, elipse.cy, elipse.rx, elipse.ry, 0, 0, Math.PI * 2)
      context.stroke()
      if (curva) {
        const [start, control, end] = curva
        context.beginPath()
        context.moveTo(start.x, start.y)
        context.quadraticCurveTo(control.x, control.y, end.x, end.y)
        context.stroke()
      }
      context.font = `600 ${fonte}px ${family}`
      context.textBaseline = 'middle'
      // A halo of the background keeps the text readable over grid lines.
      context.strokeStyle = `rgb(${r}, ${g}, ${b})`
      context.lineWidth = traco * 2
      context.lineJoin = 'round'
      context.strokeText(texto, drawing.texto.x, drawing.texto.y)
      context.fillText(texto, drawing.texto.x, drawing.texto.y)
      return canvas.toDataURL('image/png')
    },
    { ...input, family: FAMILY },
  )
}
