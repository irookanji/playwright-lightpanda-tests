import { type Browser, test as base, chromium, expect } from '@playwright/test'

import { Application } from '../app'

const LIGHTPANDA_PROJECT_NAME = 'lightpanda'
const DEFAULT_LIGHTPANDA_HOST = '127.0.0.1'
const DEFAULT_LIGHTPANDA_PORT = '9222'
const LIGHTPANDA_CONNECT_TIMEOUT_MS = 60_000
const SUPPORTED_BROWSER_NAMES = ['chromium', 'firefox', 'webkit'] as const

type SupportedBrowserName = (typeof SUPPORTED_BROWSER_NAMES)[number]

const isSupportedBrowserName = (browserName: string): browserName is SupportedBrowserName =>
  SUPPORTED_BROWSER_NAMES.includes(browserName as SupportedBrowserName)

const getLightpandaWsEndpoint = (): string => {
  const explicitEndpoint = process.env.LIGHTPANDA_WS_ENDPOINT
  if (explicitEndpoint) {
    return explicitEndpoint
  }

  const host = process.env.LIGHTPANDA_HOST ?? DEFAULT_LIGHTPANDA_HOST
  const port = process.env.LIGHTPANDA_PORT ?? DEFAULT_LIGHTPANDA_PORT
  return `ws://${host}:${port}`
}

export const test = base.extend<{
  app: ReturnType<typeof Application>
}>({
  // Lightpanda speaks CDP, so Playwright Test's default connectOptions path cannot attach to it.
  browser: [
    async ({ playwright, browserName, launchOptions, headless, channel }, use, workerInfo) => {
      let browser: Browser

      if (workerInfo.project.name === LIGHTPANDA_PROJECT_NAME) {
        browser = await chromium.connectOverCDP(getLightpandaWsEndpoint(), {
          timeout: LIGHTPANDA_CONNECT_TIMEOUT_MS,
        })
      } else {
        if (!isSupportedBrowserName(browserName)) {
          throw new Error(`Unexpected browserName "${browserName}"`)
        }

        browser = await playwright[browserName].launch({
          ...launchOptions,
          headless,
          channel,
        })
      }

      try {
        await use(browser)
      } finally {
        await browser.close()
      }
    },
    { scope: 'worker' },
  ],

  app: async ({ page }, use) => {
    const app = Application(page)

    await use(app)
  },
})

export { expect }
