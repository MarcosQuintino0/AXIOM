import type { CondicoesDeRede, PerfilDeTela } from '../../../contracts/screen-measure.js'

/**
 * Network and processor of each profile, applied by the browser itself (devtools throttling), so
 * the data-ready mark is affected the same way as the other numbers. Moderate on purpose: a
 * good office connection, and a mid phone on a fair mobile network.
 */
export const PROFILES: Readonly<Record<PerfilDeTela, CondicoesDeRede>> = {
  computador: {
    largura: 1350,
    altura: 940,
    atraso_por_pedido_ms: 40,
    download_kbps: 10_240,
    upload_kbps: 10_240,
    processador_vezes_mais_lento: 2,
  },
  celular: {
    largura: 412,
    altura: 823,
    atraso_por_pedido_ms: 150,
    download_kbps: 1_600,
    upload_kbps: 750,
    processador_vezes_mais_lento: 4,
  },
}

const MOBILE_AGENT =
  'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36'

/** Lighthouse flags that apply a profile to one visit. */
export function lighthouseProfile(profile: PerfilDeTela) {
  const values = PROFILES[profile]
  const mobile = profile === 'celular'
  return {
    formFactor: mobile ? ('mobile' as const) : ('desktop' as const),
    screenEmulation: {
      mobile,
      width: values.largura,
      height: values.altura,
      deviceScaleFactor: mobile ? 1.75 : 1,
      disabled: false,
    },
    ...(mobile ? { emulatedUserAgent: MOBILE_AGENT } : { emulatedUserAgent: false as const }),
    throttlingMethod: 'devtools' as const,
    throttling: {
      requestLatencyMs: values.atraso_por_pedido_ms,
      downloadThroughputKbps: values.download_kbps,
      uploadThroughputKbps: values.upload_kbps,
      cpuSlowdownMultiplier: values.processador_vezes_mais_lento,
    },
  }
}
