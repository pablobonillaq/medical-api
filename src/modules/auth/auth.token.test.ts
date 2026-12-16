import { describe, expect, it } from 'vitest'
import { readBearerToken } from './auth.token.js'

describe('readBearerToken', () => {
  it('reads the token of a Bearer header', () => {
    expect(readBearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi')
  })

  it('accepts the scheme in any case, as HTTP does', () => {
    expect(readBearerToken('bearer abc.def.ghi')).toBe('abc.def.ghi')
  })

  it('finds nothing without the header', () => {
    expect(readBearerToken(undefined)).toBeUndefined()
  })

  it.each(['Bearer', 'Bearer ', 'Basic dXNlcjpwYXNz', 'Bearer a b', 'abc.def.ghi'])(
    'gives an empty token for "%s", which no session matches',
    (header) => {
      expect(readBearerToken(header)).toBe('')
    },
  )
})
