import { type Browser, chromium, type LaunchOptions } from 'playwright'

/** The browser of Playwright first, then the ones installed on the machine. */
const browsers: { nome: string; options: LaunchOptions }[] = [
  { nome: 'Chromium do Playwright', options: {} },
  { nome: 'Chrome', options: { channel: 'chrome' } },
  { nome: 'Edge', options: { channel: 'msedge' } },
]

/** Start a headless browser with a temporary profile; nothing is installed or downloaded. */
export async function launchBrowser(
  launch: (options: LaunchOptions) => Promise<Browser> = (options) => chromium.launch(options),
): Promise<Browser> {
  const failures: string[] = []
  for (const { nome, options } of browsers) {
    try {
      return await launch(options)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      failures.push(`${nome}: ${reason.split('\n')[0] ?? ''}`)
    }
  }
  throw new Error(
    `Nenhum navegador abriu para marcar os prints. Instale o Chrome, o Edge ou o Chromium do Playwright.\n- ${failures.join('\n- ')}`,
  )
}
