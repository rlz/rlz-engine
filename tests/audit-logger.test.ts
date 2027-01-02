import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import fastify from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'

import { getAuditLogger, getAuditLogReader, initAuditLogger } from '../src/back/logger/audit-logger.js'
import { SystemLogger } from '../src/back/logger/system-logger.js'

type AppEvent = { type: 'user.registered'; userId: string } | { type: 'payment.failed'; userId: string; reason: string }

describe('audit logger', () => {
    let workingDirectory: string | undefined
    let closeLogger: (() => void) | undefined

    afterEach(async () => {
        closeLogger?.()
        closeLogger = undefined
        if (workingDirectory !== undefined) {
            await rm(workingDirectory, { recursive: true, force: true })
            workingDirectory = undefined
        }
    })

    it('activates previously created typed loggers after initialization and returns to no-op after close', async () => {
        const audit = getAuditLogger<AppEvent>('APP')
        audit.info({ type: 'user.registered', userId: 'user-1' })

        workingDirectory = await mkdtemp(join(tmpdir(), 'rlz-engine-audit-'))
        closeLogger = initAuditLogger({
            mode: 'sqlite',
            path: join(workingDirectory, 'logs.sqlite'),
            retentionMs: 60_000,
            maxRecords: 100,
            cleanupIntervalMs: 60_000
        })

        audit.info({ type: 'user.registered', userId: 'user-1' })
        const reader = getAuditLogReader()
        const page = reader.read({ limit: 10, offset: 0 })

        expect(page.total).toBe(1)
        expect(page.records[0]).toMatchObject({
            level: 'info',
            module: 'APP',
            type: 'user.registered',
            data: { userId: 'user-1' }
        })
        expect(page.records[0]).not.toHaveProperty('message')

        closeLogger()
        closeLogger = undefined
        audit.info({ type: 'payment.failed', userId: 'user-1', reason: 'declined' })
        expect(reader.read({ limit: 10, offset: 0 })).toEqual({ records: [], total: 0 })
    })

    it('filters stored events by module and level', async () => {
        workingDirectory = await mkdtemp(join(tmpdir(), 'rlz-engine-audit-'))
        closeLogger = initAuditLogger({
            mode: 'sqlite',
            path: join(workingDirectory, 'logs.sqlite'),
            retentionMs: 60_000,
            maxRecords: 100,
            cleanupIntervalMs: 60_000
        })

        getAuditLogger<AppEvent>('APP').info({ type: 'user.registered', userId: 'user-1' })
        getAuditLogger<AppEvent>('APP').error({ type: 'payment.failed', userId: 'user-2', reason: 'declined' })
        getAuditLogger<AppEvent>('APP').fatal({ type: 'payment.failed', userId: 'user-4', reason: 'fatal' })
        getAuditLogger<AppEvent>('OTHER').warn({ type: 'payment.failed', userId: 'user-5', reason: 'warning' })
        getAuditLogger<AppEvent>('OTHER').info({ type: 'user.registered', userId: 'user-3' })

        expect(getAuditLogReader().read({ module: 'APP', level: 'error', limit: 10, offset: 0 })).toMatchObject({
            total: 1,
            records: [{ type: 'payment.failed', module: 'APP', level: 'error' }]
        })
        const payments = getAuditLogReader().read({ types: ['payment.failed'], limit: 10, offset: 0 })
        expect(payments.total).toBe(3)
        expect(payments.records.map(({ type }) => type)).toEqual(['payment.failed', 'payment.failed', 'payment.failed'])
        expect(getAuditLogReader().readFilters()).toEqual({ modules: ['APP', 'OTHER'], types: ['payment.failed', 'user.registered'] })
        expect(
            getAuditLogReader()
                .read({ minLevel: 'warn', limit: 10, offset: 0 })
                .records.map(({ level }) => level)
                .sort()
        ).toEqual(['error', 'fatal', 'warn'])
    })

    it('indexes types in an existing database and preserves trace filtering', async () => {
        workingDirectory = await mkdtemp(join(tmpdir(), 'rlz-engine-audit-'))
        const path = join(workingDirectory, 'logs.sqlite')
        const db = new DatabaseSync(path)
        db.exec(`
            CREATE TABLE audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT, time TEXT NOT NULL, level TEXT NOT NULL,
                module TEXT NOT NULL, type TEXT NOT NULL, data TEXT, error TEXT
            ) STRICT;
            INSERT INTO audit_logs (time, level, module, type) VALUES
                ('2026-01-01T00:00:00.000Z', 'info', 'APP', 'valid'),
                ('2026-01-01T00:00:01.000Z', 'unknown', 'APP', 'invalid');
        `)
        db.close()

        closeLogger = initAuditLogger({ mode: 'sqlite', path, retentionMs: 100 * 365 * 24 * 60 * 60 * 1000, maxRecords: 100 })
        expect(getAuditLogReader().readFilters()).toEqual({ modules: ['APP'], types: ['invalid', 'valid'] })
        expect(
            getAuditLogReader()
                .read({ minLevel: 'trace', limit: 10, offset: 0 })
                .records.map(({ type }) => type)
        ).toEqual(['valid'])

        const inspection = new DatabaseSync(path, { readOnly: true })
        try {
            const plan = inspection.prepare('EXPLAIN QUERY PLAN SELECT DISTINCT type FROM audit_logs ORDER BY type').all()
            expect(plan.some((row) => String(row.detail).includes('COVERING INDEX audit_logs_type'))).toBe(true)
        } finally {
            inspection.close()
        }
    })

    it('filters by multiple included or excluded modules and inclusive time bounds', async () => {
        workingDirectory = await mkdtemp(join(tmpdir(), 'rlz-engine-audit-'))
        closeLogger = initAuditLogger({
            mode: 'sqlite',
            path: join(workingDirectory, 'logs.sqlite'),
            retentionMs: 60_000,
            maxRecords: 100,
            cleanupIntervalMs: 60_000
        })
        const first = getAuditLogger<AppEvent>('APP')
        const second = getAuditLogger<AppEvent>('OTHER')
        first.info({ type: 'user.registered', userId: '1' })
        second.info({ type: 'user.registered', userId: '2' })
        getAuditLogger<AppEvent>('THIRD').info({ type: 'user.registered', userId: '3' })
        const all = getAuditLogReader().read({ limit: 10, offset: 0 })
        expect(getAuditLogReader().read({ module: 'APP,OTHER', limit: 10, offset: 0 }).total).toBe(2)
        expect(getAuditLogReader().read({ module: '-APP,OTHER', limit: 10, offset: 0 }).total).toBe(1)
        expect(
            getAuditLogReader().read({
                from: all.records.at(-1)!.time,
                to: all.records[0]!.time,
                limit: 10,
                offset: 0
            }).total
        ).toBe(3)
    })

    it('stores SystemLogger messages under one event type with logger bindings', async () => {
        workingDirectory = await mkdtemp(join(tmpdir(), 'rlz-engine-audit-'))
        closeLogger = initAuditLogger({
            mode: 'sqlite',
            path: join(workingDirectory, 'logs.sqlite'),
            retentionMs: 60_000,
            maxRecords: 100,
            cleanupIntervalMs: 60_000
        })

        const logger = new SystemLogger('http', { debug: true })
        logger.info({ requestId: 'request-1' }, 'request completed')

        expect(getAuditLogReader().read({ module: 'SYSTEM', limit: 10, offset: 0 })).toMatchObject({
            total: 1,
            records: [
                {
                    type: 'system-event',
                    data: { requestId: 'request-1', message: 'request completed', logger: 'http' }
                }
            ]
        })
    })

    it('omits request query parameters from Fastify logs', async () => {
        workingDirectory = await mkdtemp(join(tmpdir(), 'rlz-engine-audit-'))
        closeLogger = initAuditLogger({
            mode: 'sqlite',
            path: join(workingDirectory, 'logs.sqlite'),
            retentionMs: 60_000,
            maxRecords: 100,
            cleanupIntervalMs: 60_000
        })
        const app = fastify({ loggerInstance: new SystemLogger('http', { debug: true }) })
        app.get('/authorize', async () => ({ ok: true }))
        try {
            await app.inject({ method: 'GET', url: '/authorize?state=private-state&code_challenge=private-challenge' })
            const records = getAuditLogReader().read({ module: 'SYSTEM', limit: 100, offset: 0 }).records
            expect(JSON.stringify(records)).not.toContain('private-state')
            expect(JSON.stringify(records)).not.toContain('private-challenge')
            expect(JSON.stringify(records)).toContain('/authorize?[REDACTED]')
            app.log.child({ req: { url: '/authorize?state=child-secret' } }).info('bound request')
            const updated = getAuditLogReader().read({ module: 'SYSTEM', limit: 100, offset: 0 }).records
            expect(JSON.stringify(updated)).not.toContain('child-secret')
        } finally {
            await app.close()
        }
    })
})
