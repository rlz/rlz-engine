import { connect, type ClientHttp2Session, type IncomingHttpHeaders } from 'node:http2'
import type { AddressInfo } from 'node:net'

import fastifyCookie from '@fastify/cookie'
import fastify from 'fastify'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { AUTH_MODULE } from '../src/back/auth/module.js'
import { authenticateSession, verifySessionCsrf } from '../src/back/auth/session.js'
import type { AuthStorage } from '../src/back/auth/storage.js'
import { configureAjvFormats } from '../src/back/http/ajv-formats.js'
import { registerRpcRoutes } from '../src/back/http/server.js'
import { rpc } from '../src/back/rpc/rpc.js'

async function post(client: ClientHttp2Session, path: string, origin: string, body: object, headers: Record<string, string> = {}) {
    const request = client.request({ ':method': 'POST', ':path': path, origin, 'content-type': 'application/json', ...headers })
    let responseHeaders: IncomingHttpHeaders = {}
    request.on('response', (received) => {
        responseHeaders = received
    })
    request.resume()
    await new Promise<void>((resolve, reject) => {
        request.on('end', resolve)
        request.on('error', reject)
        request.end(JSON.stringify(body))
    })
    return responseHeaders[':status']
}

describe('HTTP/2 authentication', () => {
    it('accepts same-origin signin and protected RPC while rejecting cross-origin requests', async () => {
        const token = 'B'.repeat(43)
        const userId = '01900000-0000-7000-8000-000000000001'
        const storage = {
            getUser: async () => null,
            getSession: async () => ({ userId, csrfToken: token, lastActivityAt: new Date() }),
            getUserById: async () => ({ _id: userId, name: 'test', email: 'test@example.com' }),
            touchSession: async () => undefined
        } as unknown as AuthStorage
        const protectedRpc = rpc('test').add({
            name: 'protected',
            v: 1,
            bodySchema: z.object({}),
            respSchema: z.object({ ok: z.literal(true) }),
            cookieAuth: {
                authenticate: (context) => authenticateSession(storage, context),
                verifyCsrf: (context, session) => verifySessionCsrf(storage, context, session)
            },
            action: () => ({ ok: true as const })
        })
        const app = fastify({ http2: true, ajv: { plugins: [configureAjvFormats] } })
        await app.register(fastifyCookie)
        await registerRpcRoutes(app, [AUTH_MODULE.makeRpc(storage), protectedRpc], [])
        await app.listen({ port: 0, host: '127.0.0.1' })
        const origin = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
        const client = connect(origin)
        const headers = { cookie: `__Host-session=${'A'.repeat(43)}`, 'x-csrf-token': token }
        try {
            expect(await post(client, '/rpc/auth_signin_v1', origin, { name: 'unknown', password: '' })).toBe(401)
            expect(await post(client, '/rpc/auth_signin_v1', 'http://attacker.example', { name: 'unknown', password: '' })).toBe(403)
            expect(await post(client, '/rpc/auth_session_v1', origin, {}, headers)).toBe(200)
            expect(await post(client, '/rpc/test_protected_v1', origin, {}, headers)).toBe(200)
            expect(await post(client, '/rpc/test_protected_v1', 'http://attacker.example', {}, headers)).toBe(403)
            expect(await post(client, '/rpc/test_protected_v1', origin, {}, { cookie: headers.cookie })).toBe(403)
        } finally {
            client.close()
            await app.close()
        }
    })
})
