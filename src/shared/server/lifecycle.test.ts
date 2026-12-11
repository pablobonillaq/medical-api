import { createServer } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { configureTimeouts, createShutdown } from './lifecycle.js'

afterEach(() => {
  vi.useRealTimers()
})

describe('configureTimeouts', () => {
  it('keeps idle connections longer than the proxy, and waits for headers longer still', () => {
    const server = createServer()

    configureTimeouts(server, 65_000)

    expect(server.keepAliveTimeout).toBe(65_000)
    expect(server.headersTimeout).toBe(66_000)
  })
})

describe('createShutdown', () => {
  const setup = (steps: (() => Promise<unknown>)[]) => {
    const exit = vi.fn()
    const log = vi.fn()
    return { exit, log, shutdown: createShutdown({ steps, timeoutMs: 1_000, exit, log }) }
  }

  it('runs each step in order and exits with 0, only once', async () => {
    const order: string[] = []
    const { exit, log, shutdown } = setup([
      () => Promise.resolve(order.push('worker')),
      () => Promise.resolve(order.push('sockets')),
      () => Promise.resolve(order.push('database')),
    ])

    await Promise.all([shutdown(), shutdown()])

    expect(order).toEqual(['worker', 'sockets', 'database'])
    expect(exit).toHaveBeenCalledExactlyOnceWith(0)
    expect(log).not.toHaveBeenCalled()
  })

  it('exits with 1 when a step fails, without running the next ones', async () => {
    const error = new Error('database is gone')
    const last = vi.fn(async () => {})
    const { exit, log, shutdown } = setup([() => Promise.reject(error), last])

    await shutdown()

    expect(last).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalledWith('Shutdown failed', error)
    expect(exit).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('exits with 1 when a step hangs past the time limit', async () => {
    vi.useFakeTimers()
    const { exit, log, shutdown } = setup([() => new Promise(() => {})])

    void shutdown()
    await vi.advanceTimersByTimeAsync(1_000)

    expect(log).toHaveBeenCalledWith('Shutdown took longer than 1000 ms, exiting')
    expect(exit).toHaveBeenCalledExactlyOnceWith(1)
  })
})
