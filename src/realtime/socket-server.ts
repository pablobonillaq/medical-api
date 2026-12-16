import type { Server as HttpServer } from 'node:http'
import { Server } from 'socket.io'
import { ACCESS_TOKEN_COOKIE } from '../modules/auth/auth.constants.js'
import { authService } from '../modules/auth/auth.service.js'
import type { Role } from '../modules/users/users.schema.js'
import { AppError, ForbiddenError, UnauthorizedError } from '../shared/errors/app-error.js'
import { readCookie } from '../shared/utils/cookies.js'
import { STAFF_ROOM, userRoom } from './rooms.js'
import type { AppServer, AppSocket } from './socket.types.js'
import { registerChatBroadcast } from './chat-broadcast.js'
import { registerChatHandlers } from './chat-handlers.js'

const CHAT_ROLES: readonly Role[] = ['patient', 'employee']

// Same session as the REST API: the token the mobile app passes as io(url, { auth: { token } }), or
// the httpOnly cookie that travels with the browser's handshake request
const handshakeToken = ({ handshake }: AppSocket) => {
  const { token } = handshake.auth as { token?: unknown }
  if (token !== undefined) return typeof token === 'string' ? token : ''
  return readCookie(handshake.headers.cookie, ACCESS_TOKEN_COOKIE)
}

const authenticateSocket = async (socket: AppSocket) => {
  const token = handshakeToken(socket)
  if (!token) throw new UnauthorizedError()

  const { userId, expiresAt } = authService.verifyToken(token)
  const user = await authService.getActiveUser(userId)
  if (!CHAT_ROLES.includes(user.role)) {
    throw new ForbiddenError('The chat is only available to patients and front desk staff')
  }

  socket.data.user = user
  // A socket must not outlive its session. unref(): this timer alone does not keep Node.js running.
  const timer = setTimeout(() => socket.disconnect(true), expiresAt.getTime() - Date.now()).unref()
  socket.on('disconnect', () => clearTimeout(timer))
}

export const createSocketServer = (httpServer: HttpServer): AppServer => {
  const io: AppServer = new Server(httpServer)

  // Runs once per connection, before "connection". next(error) rejects it and the
  // client receives "connect_error" with the message.
  io.use((socket, next) => {
    authenticateSocket(socket).then(
      () => next(),
      (error: unknown) => {
        if (!(error instanceof AppError)) console.error('Socket authentication failed', error)
        next(new Error(error instanceof AppError ? error.message : 'Authentication failed'))
      },
    )
  })

  io.on('connection', (socket) => {
    const { user } = socket.data
    void socket.join(userRoom(user.id))
    if (user.role === 'employee') void socket.join(STAFF_ROOM)
    registerChatHandlers(socket)
  })

  // Stop listening to domain events when the server closes (io.close() closes it too)
  const stopBroadcast = registerChatBroadcast(io)
  httpServer.once('close', stopBroadcast)

  return io
}
