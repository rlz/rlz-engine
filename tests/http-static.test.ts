import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import fastify from 'fastify'
import { expect, it } from 'vitest'

import { addStaticEndpoints } from '../src/back/http/static.js'

it('serves static files and the SPA fallback without exposing dotfiles', async () => {
    const root = await mkdtemp(join(tmpdir(), 'rlz-engine-static-'))
    const app = fastify()
    try {
        await mkdir(join(root, '.well-known'))
        await Promise.all([
            writeFile(join(root, 'index.html'), '<html>app</html>'),
            writeFile(join(root, 'app.js'), 'app asset'),
            writeFile(join(root, '.env'), 'private value'),
            writeFile(join(root, '.well-known', 'example'), 'hidden value')
        ])
        addStaticEndpoints(app, root)
        await app.ready()

        const asset = await app.inject({ url: '/app.js' })
        expect(asset.statusCode).toBe(200)
        expect(asset.body).toBe('app asset')

        for (const url of ['/client/route', '/.env', '/.well-known/example']) {
            const response = await app.inject({ url })
            expect(response.statusCode).toBe(200)
            expect(response.headers['content-type']).toContain('text/html')
            expect(response.body).toBe('<html>app</html>')
        }
    } finally {
        await app.close()
        await rm(root, { recursive: true, force: true })
    }
})
