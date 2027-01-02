import cookie from '@fastify/cookie'
import fastify from 'fastify'
import type { AddressInfo } from 'node:net'
import { expect, test } from 'vitest'

import { registerApplicationRoutes, runServer } from '../src/back/http/server.js'

test('application routes can use shared plugins and well-known paths', async () => {
    const server = fastify()
    await server.register(cookie)
    await registerApplicationRoutes(server, async (app) => {
        app.get('/.well-known/application-metadata', async (request) => ({ cookie: request.cookies.example }))
    })
    try {
        const response = await server.inject({
            method: 'GET',
            url: '/.well-known/application-metadata',
            headers: { cookie: 'example=present' }
        })
        expect(response.statusCode).toBe(200)
        expect(response.json()).toEqual({ cookie: 'present' })
    } finally {
        await server.close()
    }
})

test('runServer serves application routes on its development listener', async () => {
    let port = 0
    const shutdown = await runServer({
        production: false,
        domain: 'localhost',
        certDir: './certs',
        staticDir: process.cwd(),
        unsecurePort: 0,
        rpc: [],
        admRpc: [],
        routes: async (server) => {
            server.addHook('onListen', async () => {
                port = (server.server.address() as AddressInfo).port
            })
            server.get('/.well-known/application-metadata', async () => ({ ok: true }))
        }
    })
    try {
        expect(port).toBeGreaterThan(0)
        const response = await fetch(`http://localhost:${port}/.well-known/application-metadata`)
        expect(response.status).toBe(200)
        expect(await response.json()).toEqual({ ok: true })
    } finally {
        await shutdown()
    }
})
