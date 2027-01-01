import { describe, expect, it } from 'vitest'

import { formatAuditRecord } from '../src/back/logger/format.js'

describe('audit record formatting', () => {
    it('prints serialized Fastify error stacks on separate lines while preserving metadata', () => {
        const output = formatAuditRecord(
            {
                time: '2026-01-01T00:00:00.000Z',
                level: 'error',
                module: 'SYSTEM',
                type: 'system-event',
                data: { err: { type: 'Error', message: 'failed', stack: 'Error: failed\n    at handler', statusCode: 500 } }
            },
            false
        )

        expect(output).toContain("err: { type: 'Error', message: 'failed', statusCode: 500 }\n    Error: failed\n        at handler")
        expect(output).not.toContain('\\n')
    })

    it('keeps ordinary err fields and other structured values intact', () => {
        const output = formatAuditRecord(
            {
                time: '2026-01-01T00:00:00.000Z',
                level: 'info',
                module: 'APP',
                type: 'event',
                data: { err: { message: 'no stack' }, other: { stack: 'one\ntwo' } }
            },
            false
        )
        expect(output).toContain("err: { message: 'no stack' }")
        expect(output).toContain("other: { stack: 'one\\ntwo' }")
    })
})
