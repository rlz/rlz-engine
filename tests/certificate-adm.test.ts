import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import responseValidation from '@fastify/response-validation'
import sensible from '@fastify/sensible'
import fastify from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'

import { writeAdminSecretHash } from '../src/back/auth/admin-secret.js'
import { CERTIFICATE_MODULE } from '../src/back/certificate/module.js'
import { configureAjvFormats } from '../src/back/http/ajv-formats.js'
import { registerRpcRoutes } from '../src/back/http/server.js'

describe('certificate administration', () => {
    let workingDirectory: string | undefined

    afterEach(async () => {
        if (workingDirectory !== undefined) {
            await rm(workingDirectory, { recursive: true, force: true })
            workingDirectory = undefined
        }
    })

    it('reports a missing certificate through protected administrative RPC', async () => {
        workingDirectory = await mkdtemp(join(tmpdir(), 'rlz-engine-certificate-admin-'))
        const secret = 'a-valid-certificate-admin-secret'
        await writeAdminSecretHash(join(workingDirectory, 'auth', 'admin-secret'), secret)

        const app = fastify({ ajv: { plugins: [configureAjvFormats] } })
        await app.register(sensible)
        await app.register(responseValidation, { ajv: { plugins: [configureAjvFormats] } })
        const originalDirectory = process.cwd()
        process.chdir(workingDirectory)
        await registerRpcRoutes(
            app,
            [],
            [CERTIFICATE_MODULE.makeAdmRpc({ certDir: join(workingDirectory, 'cert'), domain: 'example.com' })]
        )
        await app.ready()

        try {
            const unauthorized = await app.inject({ method: 'POST', url: '/.adm/rpc/certificate_status_v1', payload: {} })
            expect(unauthorized.statusCode).toBe(403)

            const response = await app.inject({
                method: 'POST',
                url: '/.adm/rpc/certificate_status_v1',
                headers: { authorization: `Bearer ${secret}` },
                payload: {}
            })

            expect(response.statusCode).toBe(200)
            expect(response.json()).toEqual({
                domain: 'example.com',
                certificateFound: false,
                renewalOverdue: true,
                expired: false
            })
            expect(response.json()).not.toHaveProperty('privateKey')
        } finally {
            await app.close()
            process.chdir(originalDirectory)
        }
    })

    it('resolves an asynchronous domain provider when reading certificate status', async () => {
        workingDirectory = await mkdtemp(join(tmpdir(), 'rlz-engine-certificate-domain-'))
        let calls = 0
        const endpoint = CERTIFICATE_MODULE.makeAdmRpc({
            certDir: workingDirectory,
            domain: async () => {
                calls += 1
                return 'async.example.com'
            }
        }).endpoints[0]

        const result = await endpoint.action({})

        expect(result).toMatchObject({ domain: 'async.example.com', certificateFound: false })
        expect(calls).toBe(1)
    })

    it('resolves a synchronous domain provider when reading certificate status', async () => {
        workingDirectory = await mkdtemp(join(tmpdir(), 'rlz-engine-certificate-domain-'))
        const endpoint = CERTIFICATE_MODULE.makeAdmRpc({
            certDir: workingDirectory,
            domain: () => 'sync.example.com'
        }).endpoints[0]

        const result = await endpoint.action({})

        expect(result).toMatchObject({ domain: 'sync.example.com', certificateFound: false })
    })
})
