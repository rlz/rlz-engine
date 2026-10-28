import z from 'zod'

import { admRpc } from '../rpc/rpc.js'
import { getAuditLogReader, type AuditLogQuery, type LogLevel } from './audit-logger.js'

const auditLogQuerySchema = z.object({
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
    module: z.string().min(1).optional(),
    types: z.array(z.string().min(1)).optional(),
    level: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).optional(),
    minLevel: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).optional(),
    limit: z.number().int().min(1).max(1000).optional(),
    offset: z.number().int().min(0).optional()
})

const auditLogPageSchema = z.object({
    records: z.array(
        z.object({
            id: z.number().int().nonnegative(),
            time: z.iso.datetime(),
            level: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']),
            module: z.string(),
            type: z.string(),
            data: z.record(z.string(), z.unknown()).optional(),
            error: z.object({ name: z.string(), message: z.string(), stack: z.string().optional() }).optional()
        })
    ),
    total: z.number().int().nonnegative()
})

const auditLogFiltersSchema = z.object({ modules: z.array(z.string()), types: z.array(z.string()) })

/** Creates the administrative endpoint for browsing the active SQLite audit log. */
export function makeAuditLogAdmRpc() {
    return admRpc('audit')
        .add({
            name: 'logs',
            v: 1,
            bodySchema: auditLogQuerySchema,
            respSchema: auditLogPageSchema,
            action: (body) => getAuditLogReader().read(toAuditLogQuery(body))
        })
        .add({
            name: 'filters',
            v: 1,
            bodySchema: z.object({}),
            respSchema: auditLogFiltersSchema,
            action: () => getAuditLogReader().readFilters()
        })
}

function toAuditLogQuery(body: z.infer<typeof auditLogQuerySchema>): AuditLogQuery {
    return {
        ...(body.from === undefined ? {} : { from: body.from }),
        ...(body.to === undefined ? {} : { to: body.to }),
        ...(body.module === undefined ? {} : { module: body.module }),
        ...(body.types === undefined ? {} : { types: body.types }),
        ...(body.level === undefined ? {} : { level: body.level as LogLevel }),
        ...(body.minLevel === undefined ? {} : { minLevel: body.minLevel as LogLevel }),
        limit: body.limit ?? 100,
        offset: body.offset ?? 0
    }
}
