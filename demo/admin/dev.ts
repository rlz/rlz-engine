import { mkdir, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

import { createServer } from 'vite'

import { writeAdminSecretHash } from '../../src/back/auth/admin-secret.js'
import { runServer } from '../../src/back/http/server.js'
import type { AuditRecord } from '../../src/back/logger/audit-logger.js'
import { LOGGER_MODULE } from '../../src/back/logger/module.js'
import { SqliteAuditStorage } from '../../src/back/logger/sqlite-storage.js'
import { ADM_AUTH_RPC } from '../../src/back/rpc/rpc.js'

const demoDirectory = path.dirname(fileURLToPath(import.meta.url))
const dataDirectory = path.join(demoDirectory, '.demo-data')
const demoSecret = 'demo-admin-secret'

await rm(dataDirectory, { recursive: true, force: true })
await mkdir(dataDirectory, { recursive: true })
process.chdir(dataDirectory)
await writeAdminSecretHash(path.resolve('auth/admin-secret'), demoSecret)
seedAuditDatabase(path.resolve('logs.sqlite'))

const shutdownBackend = await runServer({
    production: false,
    auditSqlite: true,
    domain: 'localhost',
    certDir: path.join(dataDirectory, 'certificates'),
    staticDir: demoDirectory,
    unsecurePort: 8080,
    rpc: [],
    admRpc: [ADM_AUTH_RPC, LOGGER_MODULE.makeAdmRpc()]
})

const vite = await createServer({
    configFile: path.join(demoDirectory, 'vite.config.ts'),
    root: demoDirectory,
    server: { host: '127.0.0.1', port: 5173, strictPort: true }
})

try {
    await vite.listen()
} catch (error) {
    await shutdownBackend()
    throw error
}

process.stdout.write('Admin demo: http://127.0.0.1:5173\n')

let stopping = false
const shutdown = async () => {
    if (stopping) return
    stopping = true
    await vite.close()
    await shutdownBackend()
}
process.once('SIGINT', () => void shutdown())
process.once('SIGTERM', () => void shutdown())

function seedAuditDatabase(databasePath: string): void {
    const storage = new SqliteAuditStorage({ path: databasePath, retentionMs: 30 * 24 * 60 * 60 * 1000, maxRecords: 1000 })
    try {
        if (storage.read({ limit: 1, offset: 0 }).total > 0) return

        const levels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const
        const types = ['request-completed', 'user-signed-in', 'config-updated', 'job-failed']
        const modules = ['HTTP', 'AUTH', 'SETTINGS', 'WORKER']
        const now = Date.now()
        for (let index = 0; index < 600; index += 1) {
            const type = types[index % types.length]
            const record: AuditRecord = {
                time: new Date(now - index * 5_000).toISOString(),
                level: type === 'job-failed' ? 'error' : levels[index % levels.length],
                module: modules[index % modules.length],
                type,
                data: {
                    requestId: `req-${String(index + 1).padStart(4, '0')}`,
                    method: index % 2 ? 'GET' : 'POST',
                    path: `/api/v2/organizations/${(index % 27) + 1}/projects/${(index % 83) + 1}/audit-events?include=metadata,history&cursor=${String(index).padStart(8, '0')}`,
                    durationMs: 18 + ((index * 37) % 9200),
                    remoteAddress: `192.0.2.${(index % 250) + 1}`,
                    userAgent:
                        `DemoBrowser/134.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.${1200 + index}.0 Safari/537.36` +
                        ` demo-request-${index + 1}-with-a-deliberately-long-user-agent-value-to-test-horizontal-overflow`,
                    query: `filter[status]=processed&filter[owner]=operator-${(index % 19) + 1}&include=actor,metadata,previousState,nextState&trace=${String(index).repeat(12)}`,
                    payloadPreview: `Record ${index + 1}: ${'This deliberately long payload preview is included to make the audit table wider and verify horizontal scrolling across a large structured event. '.repeat(8)}`,
                    request: {
                        headers: {
                            authorization: `Bearer demo-token-${String(index).padStart(6, '0')}-${'x'.repeat(96)}`,
                            'x-correlation-id': `corr-${String(index + 1).padStart(8, '0')}-${'c'.repeat(64)}`
                        },
                        metadata: {
                            region: 'eu-central-1',
                            attempt: (index % 5) + 1,
                            tags: ['scroll-test', 'demo', `batch-${Math.floor(index / 50)}`]
                        }
                    },
                    ...(type === 'user-signed-in' ? { userId: `user-${(index % 8) + 1}`, provider: 'password' } : {}),
                    ...(type === 'config-updated' ? { section: 'notifications', changed: ['emailEnabled', 'digestHour'] } : {}),
                    ...(type === 'job-failed' ? { jobId: `job-${index + 1}`, retry: index % 3 } : {})
                },
                ...(type === 'job-failed' ? { error: { name: 'TimeoutError', message: 'Worker exceeded the 30 second limit.' } } : {})
            }
            storage.write(record)
        }
    } finally {
        storage.close()
    }
}
