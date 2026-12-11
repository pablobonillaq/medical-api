import type { Server } from 'node:http'

// Load balancers and reverse proxies keep idle connections to the API open to reuse them (60 s
// on many of them). Node.js closes an idle connection after 5 s; if that happens just as the
// proxy sends a request on it, the visitor gets a 502. So the API keeps them open a little longer
// than the proxy, and waits for the headers longer than that, as Node.js requires
export const configureTimeouts = (server: Server, keepAliveTimeoutMs: number) => {
  server.keepAliveTimeout = keepAliveTimeoutMs
  server.headersTimeout = keepAliveTimeoutMs + 1_000
}

type ShutdownOptions = {
  // Run one after another, in this order
  steps: (() => Promise<unknown>)[]
  timeoutMs: number
  exit: (code: number) => void
  log: (message: string, error?: unknown) => void
}

// Stops the API in order when the platform asks it to (SIGTERM on a new deploy, Ctrl+C). Only
// once, however many signals arrive, and with a time limit: if a step hangs, the process exits
// with an error instead of waiting until the platform kills it
export const createShutdown = ({ steps, timeoutMs, exit, log }: ShutdownOptions) => {
  let started = false

  return async () => {
    if (started) return
    started = true
    // unref(): this timer alone does not keep Node.js running
    const timer = setTimeout(() => {
      log(`Shutdown took longer than ${timeoutMs} ms, exiting`)
      exit(1)
    }, timeoutMs).unref()

    try {
      for (const step of steps) await step()
      exit(0)
    } catch (error) {
      log('Shutdown failed', error)
      exit(1)
    } finally {
      clearTimeout(timer)
    }
  }
}
