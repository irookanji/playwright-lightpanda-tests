const DEFAULT_LIGHTPANDA_HOST = '127.0.0.1'
const DEFAULT_LIGHTPANDA_PORT = '9222'

export const getLightpandaWsEndpoint = (): string => {
  const explicitEndpoint = process.env.LIGHTPANDA_WS_ENDPOINT
  if (explicitEndpoint) {
    return explicitEndpoint
  }

  const host = process.env.LIGHTPANDA_HOST ?? DEFAULT_LIGHTPANDA_HOST
  const port = process.env.LIGHTPANDA_PORT ?? DEFAULT_LIGHTPANDA_PORT
  return `ws://${host}:${port}`
}

export const getLightpandaHttpOrigin = (): URL => {
  const endpoint = new URL(getLightpandaWsEndpoint())
  const origin = new URL(endpoint.href)
  origin.protocol = endpoint.protocol === 'wss:' ? 'https:' : 'http:'
  origin.pathname = '/'
  origin.search = ''
  origin.hash = ''
  return origin
}
