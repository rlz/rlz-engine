import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import responseValidation from '@fastify/response-validation'
import sensible, { httpErrors } from '@fastify/sensible'
import fastifyCookie from '@fastify/cookie'
import fastify from 'fastify'
import { describe, expect, it } from 'vitest'
import z from 'zod'

import { writeAdminSecretHash } from '../src/back/auth/admin-secret.js'
import { CSRF_TOKEN_HEADER, makeCsrfToken, verifyCsrfToken } from '../src/back/auth/csrf.js'
import { getAuditLogger, initAuditLogger } from '../src/back/logger/audit-logger.js'
import { LOGGER_MODULE } from '../src/back/logger/module.js'
import { rlzEngine } from '../src/back/engine.js'
import { configureAjvFormats } from '../src/back/http/ajv-formats.js'
import { generateAdmAuthClient, generateAdmClient, generateClient } from '../src/back/rpc/gen.js'
import { registerRpcRoutes } from '../src/back/http/server.js'
import { admRpc, type AdmRpc, rpc } from '../src/back/rpc/rpc.js'

const differentlyConfiguredAdmRpcBuilders: readonly AdmRpc[] = [
    admRpc('audit').add({
        name: 'label',
        v: 1,
        bodySchema: z.object({}),
        respSchema: z.object({ label: z.string() }),
        action: () => ({ label: 'audit' })
    }),
    admRpc('strategies').add({
        name: 'limit',
        v: 1,
        bodySchema: z.object({}),
        respSchema: z.object({ limit: z.number() }),
        action: () => ({ limit: 10 })
    })
]

describe('RPC contracts', () => {
    it('accepts administrative builders with different option types', async () => {
        const engine = await rlzEngine({ admRpc: differentlyConfiguredAdmRpcBuilders })
        expect(engine).toBeDefined()
        expect(engine).not.toHaveProperty('admUi')
    })

    it('supports cookie authentication only when the endpoint CSRF verifier accepts the request', async () => {
        const csrfToken = makeCsrfToken()
        const builder = rpc('session').add({
            name: 'profile',
            v: 1,
            bodySchema: z.object({}),
            respSchema: z.object({ userId: z.string() }),
            cookieAuth: {
                authenticate: ({ request }) => {
                    if (request.cookies.sessionId !== 'valid-session') throw httpErrors.forbidden()
                    return 'user-1'
                },
                verifyCsrf: ({ request }) => {
                    if (!verifyCsrfToken(csrfToken, request.headers[CSRF_TOKEN_HEADER])) throw httpErrors.forbidden()
                }
            },
            action: (userId) => ({ userId })
        })
        const app = fastify()
        await app.register(sensible)
        await app.register(fastifyCookie)
        await registerRpcRoutes(app, [builder], [])
        await app.ready()

        const missingCsrf = await app.inject({
            method: 'POST',
            url: '/rpc/session_profile_v1',
            headers: { cookie: 'sessionId=valid-session' },
            payload: {}
        })
        expect(missingCsrf.statusCode).toBe(403)

        const valid = await app.inject({
            method: 'POST',
            url: '/rpc/session_profile_v1',
            headers: { cookie: 'sessionId=valid-session', [CSRF_TOKEN_HEADER]: csrfToken },
            payload: {}
        })
        expect(valid.statusCode).toBe(200)
        expect(valid.json()).toEqual({ userId: 'user-1' })

        const generated = generateClient('client.ts', builder)
        expect(generated).toContain('profile: async (body: RpcBodySessionProfileV1)')
        expect(generated).not.toContain('AuthParam')

        await app.close()
    })

    it('validates request and response bodies against endpoint schemas', async () => {
        const builder = rpc('example')
            .add({
                name: 'echo',
                v: 2,
                anonimous: true,
                bodySchema: z.object({ value: z.string() }),
                respSchema: z.object({ value: z.string() }),
                action: ({ value }) => ({ value })
            })
            .add({
                name: 'bad-response',
                v: 1,
                anonimous: true,
                bodySchema: z.object({}),
                respSchema: z.object({ value: z.string() }),
                action: () => ({ value: 42 }) as unknown as { value: string }
            })
        const app = fastify({ ajv: { customOptions: { useDefaults: false, coerceTypes: false, allErrors: true, verbose: true } } })
        await app.register(sensible)
        await app.register(responseValidation)
        await registerRpcRoutes(app, [builder], [])
        await app.ready()

        const valid = await app.inject({ method: 'POST', url: '/rpc/example_echo_v2', payload: { value: 'ok' } })
        expect(valid.statusCode).toBe(200)
        expect(valid.json()).toEqual({ value: 'ok' })

        const invalid = await app.inject({ method: 'POST', url: '/rpc/example_echo_v2', payload: { value: 42 } })
        expect(invalid.statusCode).toBe(400)

        const invalidResponse = await app.inject({ method: 'POST', url: '/rpc/example_bad-response_v1', payload: {} })
        expect(invalidResponse.statusCode).toBe(500)
        await app.close()
    })

    it('generates valid JSON Schema for strict object intersections', async () => {
        const intersection = z.intersection(z.strictObject({ left: z.string() }), z.strictObject({ right: z.string() }))
        const builder = rpc('intersection').add({
            name: 'echo',
            v: 1,
            anonimous: true,
            bodySchema: intersection,
            respSchema: z.strictObject({ left: z.string(), right: z.string() }),
            action: (body) => body
        })
        const app = fastify({
            ajv: {
                customOptions: { useDefaults: false, coerceTypes: false, removeAdditional: false, allErrors: true, verbose: true }
            }
        })
        await app.register(sensible)
        await app.register(responseValidation)
        await registerRpcRoutes(app, [builder], [])
        await app.ready()

        const valid = await app.inject({
            method: 'POST',
            url: '/rpc/intersection_echo_v1',
            payload: { left: 'a', right: 'b' }
        })
        expect(valid.statusCode).toBe(200)
        expect(valid.json()).toEqual({ left: 'a', right: 'b' })

        const extraProperty = await app.inject({
            method: 'POST',
            url: '/rpc/intersection_echo_v1',
            payload: { left: 'a', right: 'b', extra: true }
        })
        expect(extraProperty.statusCode).toBe(400)

        await app.close()
    })

    it('generates client methods and types from the registered endpoint contract', () => {
        const builder = rpc('example').add({
            name: 'echo',
            v: 2,
            anonimous: true,
            bodySchema: z.object({ value: z.string() }),
            respSchema: z.object({ accepted: z.boolean() }),
            action: () => ({ accepted: true })
        })

        const generated = generateClient('client.ts', builder)
        expect(generated).toContain('RpcBodyExampleEchoV2')
        expect(generated).toContain('RpcRespExampleEchoV2')
        expect(generated).toContain('echo: async (body: RpcBodyExampleEchoV2)')
        expect(generated).toContain('"example"')
        expect(generated).toContain('"echo"')
        expect(generated).toContain('2')
    })

    it('generates Luxon types and explicit wire conversions for Zod ISO string formats', () => {
        const builder = rpc('market').add({
            name: 'prices',
            v: 1,
            anonimous: true,
            bodySchema: z.object({
                from: z.iso.date(),
                at: z.iso.datetime(),
                rows: z.array(z.object({ date: z.iso.date().nullable().optional() })),
                byId: z.record(z.string(), z.iso.date())
            }),
            respSchema: z.object({ date: z.iso.date(), time: z.iso.time(), duration: z.iso.duration() }),
            action: () => ({ date: '2026-10-24', time: '12:30', duration: 'P1D' })
        })

        const generated = generateClient('market-client.ts', builder)
        expect(generated).toContain('encodeRpcDate')
        expect(generated).toContain('decodeRpcDate')
        expect(generated).toContain('from: DateTime<true>')
        expect(generated).toContain('at: DateTime<true>')
        expect(generated).toContain('time: string')
        expect(generated).toContain('duration: Duration')
        expect(generated).toContain('rpcCall<RpcWireBodyMarketPricesV1, RpcWireRespMarketPricesV1>')
        expect(generated).toContain('encodeRpcDate(body["from"]!)')
        expect(generated).toContain('body["rows"].map(item =>')
        expect(generated).toContain('Object.entries(body["byId"])')
        expect(generated).toContain('decodeRpcDuration((response as RpcWireRespMarketPricesV1)["duration"]!)')
    })

    it('generates typed administrative client methods using the admin secret transport', () => {
        const builder = admRpc('audit').add({
            name: 'logs',
            v: 1,
            bodySchema: z.object({ limit: z.number().optional() }),
            respSchema: z.object({ total: z.number() }),
            action: () => ({ total: 0 })
        })

        const generated = generateAdmClient('admin-client.ts', builder)
        expect(generated).toContain('AdmAuthParam')
        expect(generated).toContain('admRpcCall')
        expect(generated).toContain('RpcBodyAuditLogsV1')
        expect(generated).toContain('RpcRespAuditLogsV1')
        expect(generated).toContain('logs: async (auth: AdmAuthParam, body: RpcBodyAuditLogsV1)')
        expect(generated).toContain('ADM_RPC_CLIENT')
        expect(generated).toContain('RpcBodyAuthVerifyV1')
        expect(generated).toContain('auth: { verify: async (auth: AdmAuthParam, body: RpcBodyAuthVerifyV1): Promise<RpcRespAuthVerifyV1>')
    })

    it('generates the engine-owned auth client with a relative RPC transport import', () => {
        const generated = generateAdmAuthClient('src/client/adm/rpc-client.gen.ts')
        expect(generated).toContain('from "../rpc.js"')
        expect(generated).toContain('ADM_AUTH_RPC_CLIENT')
        expect(generated).toContain('auth: { verify: async (auth: AdmAuthParam, body: RpcBodyAuthVerifyV1)')
    })

    it('reports the standard auth RPC as a duplicate plugin name', async () => {
        const builder = admRpc('auth').add({
            name: 'custom-verify',
            v: 1,
            bodySchema: z.object({}),
            respSchema: z.object({ ok: z.boolean() }),
            action: () => ({ ok: true })
        })

        expect(() => generateAdmClient('admin-client.ts', builder)).toThrow('administrative RPC group already composed: auth')
        await expect(rlzEngine({ admRpc: [builder] })).rejects.toThrow('administrative RPC group already composed: auth')
    })

    it('registers one standard admin-secret verification endpoint', async () => {
        const workingDirectory = await mkdtemp(join(tmpdir(), 'rlz-engine-adm-auth-rpc-'))
        const secret = 'a-valid-administrative-secret'
        await writeAdminSecretHash(join(workingDirectory, 'auth', 'admin-secret'), secret)
        const builder = admRpc('audit').add({
            name: 'status',
            v: 1,
            bodySchema: z.object({}),
            respSchema: z.object({ available: z.boolean() }),
            action: () => ({ available: true })
        })
        const app = fastify()
        await app.register(sensible)
        const originalDirectory = process.cwd()
        process.chdir(workingDirectory)
        const engine = await rlzEngine({ admRpc: [builder] })
        for (const registeredBuilder of engine.admRpc) {
            await registerRpcRoutes(app, [], [registeredBuilder])
        }

        try {
            expect((await app.inject({ method: 'POST', url: '/.adm/rpc/auth_verify_v1', payload: {} })).statusCode).toBe(403)
            const response = await app.inject({
                method: 'POST',
                url: '/.adm/rpc/auth_verify_v1',
                headers: { authorization: `Bearer ${secret}` },
                payload: {}
            })
            expect(response.statusCode).toBe(200)
            expect(response.json()).toEqual({ ok: true })
        } finally {
            await app.close()
            process.chdir(originalDirectory)
            await rm(workingDirectory, { recursive: true, force: true })
        }
    })

    it('protects administrative RPC routes with the admin Bearer secret', async () => {
        const workingDirectory = await mkdtemp(join(tmpdir(), 'rlz-engine-adm-rpc-'))
        const secret = 'a-valid-administrative-secret'
        await writeAdminSecretHash(join(workingDirectory, 'auth', 'admin-secret'), secret)

        const builder = admRpc('audit').add({
            name: 'status',
            v: 1,
            bodySchema: z.object({}),
            respSchema: z.object({ available: z.boolean() }),
            action: () => ({ available: true })
        })
        const app = fastify()
        await app.register(sensible)
        await app.register(responseValidation)
        const originalDirectory = process.cwd()
        process.chdir(workingDirectory)
        await registerRpcRoutes(app, [], [builder])
        await app.ready()

        try {
            const missing = await app.inject({ method: 'POST', url: '/.adm/rpc/audit_status_v1', payload: {} })
            expect(missing.statusCode).toBe(403)

            const legacy = await app.inject({
                method: 'POST',
                url: '/.adm/rpc/audit_status_v1',
                headers: { authorization: `${secret}:anything` },
                payload: {}
            })
            expect(legacy.statusCode).toBe(403)

            const valid = await app.inject({
                method: 'POST',
                url: '/.adm/rpc/audit_status_v1',
                headers: { authorization: `Bearer ${secret}` },
                payload: {}
            })
            expect(valid.statusCode).toBe(200)
            expect(valid.json()).toEqual({ available: true })
        } finally {
            await app.close()
            process.chdir(originalDirectory)
            await rm(workingDirectory, { recursive: true, force: true })
        }
    })

    it('exposes filtered audit pages through the protected administrative RPC', async () => {
        const workingDirectory = await mkdtemp(join(tmpdir(), 'rlz-engine-audit-rpc-'))
        const secret = 'a-valid-audit-secret'
        await writeAdminSecretHash(join(workingDirectory, 'auth', 'admin-secret'), secret)
        const closeLogger = initAuditLogger({
            mode: 'sqlite',
            path: join(workingDirectory, 'logs.sqlite'),
            retentionMs: 60_000,
            maxRecords: 100,
            cleanupIntervalMs: 60_000
        })
        getAuditLogger('APP').info({ type: 'user.created', userId: 'user-1' })
        getAuditLogger('OTHER').error({ type: 'request.failed' })

        const app = fastify({ ajv: { plugins: [configureAjvFormats] } })
        await app.register(sensible)
        await app.register(responseValidation, { ajv: { plugins: [configureAjvFormats] } })
        const originalDirectory = process.cwd()
        process.chdir(workingDirectory)
        await registerRpcRoutes(app, [], [LOGGER_MODULE.makeAdmRpc()])
        await app.ready()

        try {
            const unauthorized = await app.inject({ method: 'POST', url: '/.adm/rpc/audit_logs_v1', payload: {} })
            expect(unauthorized.statusCode).toBe(403)

            const valid = await app.inject({
                method: 'POST',
                url: '/.adm/rpc/audit_logs_v1',
                headers: { authorization: `Bearer ${secret}` },
                payload: { module: 'APP', level: 'info' }
            })
            expect(valid.statusCode).toBe(200)
            expect(valid.json()).toMatchObject({
                total: 1,
                records: [{ module: 'APP', type: 'user.created', data: { userId: 'user-1' } }]
            })

            const invalidPageSize = await app.inject({
                method: 'POST',
                url: '/.adm/rpc/audit_logs_v1',
                headers: { authorization: `Bearer ${secret}` },
                payload: { limit: 1001 }
            })
            expect(invalidPageSize.statusCode).toBe(400)
        } finally {
            await app.close()
            process.chdir(originalDirectory)
            closeLogger()
            await rm(workingDirectory, { recursive: true, force: true })
        }
    })
})
