import type { Request, RequestHandler } from 'express'
import { ForbiddenError, UnauthorizedError } from '../../shared/errors/app-error.js'
import type { Role } from '../users/users.schema.js'
import { ACCESS_TOKEN_COOKIE } from './auth.constants.js'
import { authService } from './auth.service.js'
import { readBearerToken } from './auth.token.js'
import { getAuthUser } from './auth.user.js'

// The session token: in the Authorization header (the mobile app) or in the httpOnly cookie (the
// browser). The header wins when a request has both
const sessionToken = (req: Request): unknown =>
  readBearerToken(req.headers.authorization) ??
  (req.cookies as Record<string, unknown>)[ACCESS_TOKEN_COOKIE]

export const authenticate: RequestHandler = async (req, _res, next) => {
  const token = sessionToken(req)
  if (typeof token !== 'string') throw new UnauthorizedError()

  const { userId } = authService.verifyToken(token)
  req.user = await authService.getActiveUser(userId)
  next()
}

export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!roles.includes(getAuthUser(req).role)) throw new ForbiddenError()
    next()
  }

// For routes anyone can see, like the clinic's services and doctors. Without a session token the
// request goes on as a visitor (no req.user); with one, the session must be valid, as in
// authenticate, so an expired or forged token is never treated as a visitor by mistake
export const optionalAuthenticate: RequestHandler = async (req, res, next) => {
  if (sessionToken(req) === undefined) {
    next()
    return
  }
  await authenticate(req, res, next)
}
