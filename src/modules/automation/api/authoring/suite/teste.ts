import { test as captura } from '../../capture/runner/api-capture.js'
import {
  type Conferencia,
  conferirCampos,
  type Leitura,
  lerEConferir as lerEConferirCampos,
} from './conferencia.js'

/** `test` da suíte: a captura oficial com a conferência de vários campos. */
export const test = captura.extend<{
  conferir: (conferencia: Conferencia) => readonly string[]
  lerEConferir: (leitura: Leitura) => Promise<unknown>
}>({
  conferir: async ({ capture }, use) => {
    await use((conferencia) => conferirCampos(capture, conferencia))
  },
  lerEConferir: async ({ capture }, use) => {
    await use((leitura) => lerEConferirCampos(capture, leitura))
  },
})
