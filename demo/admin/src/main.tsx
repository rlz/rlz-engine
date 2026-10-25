import '@fontsource/roboto/300.css'
import '@fontsource/roboto/400.css'
import '@fontsource/roboto/500.css'
import '@fontsource/roboto/700.css'

import React from 'react'
import { createRoot } from 'react-dom/client'
import { createTheme, CssBaseline, ThemeProvider } from '@mui/material'

import { AdminApp, type AdmModule } from '../../../src/client/adm/admin.js'
import { AuditLogs } from '../../../src/client/adm/audit-logs.js'

const demoSecret = 'demo-admin-secret'
const modules: AdmModule[] = [{ name: 'audit', title: 'Audit log', component: AuditLogs }]
const now = Date.now()
const records = Array.from({ length: 42 }, (_, index) => {
    const ageMinutes = index * 3 + (index % 5) * 2
    const types = ['request-completed', 'user-signed-in', 'config-updated', 'job-failed']
    const moduleNames = ['HTTP', 'AUTH', 'SETTINGS', 'WORKER']
    const type = types[index % types.length]
    const level = type === 'job-failed' ? 'error' : index % 4 === 0 ? 'warn' : 'info'
    return {
        id: index + 1,
        time: new Date(now - ageMinutes * 60_000).toISOString(),
        level,
        module: moduleNames[index % moduleNames.length],
        type,
        data: {
            requestId: `req-${String(index + 1).padStart(4, '0')}`,
            ...(type === 'request-completed' ? { method: index % 2 ? 'GET' : 'POST', path: `/api/items/${index + 1}` } : {}),
            ...(type === 'user-signed-in' ? { userId: `user-${(index % 8) + 1}`, provider: 'password' } : {}),
            ...(type === 'config-updated' ? { section: 'notifications', changed: ['emailEnabled', 'digestHour'] } : {}),
            ...(type === 'job-failed' ? { jobId: `job-${index + 1}`, retry: index % 3 } : {})
        },
        ...(type === 'job-failed' ? { error: { name: 'TimeoutError', message: 'Worker exceeded the 30 second limit.' } } : {})
    }
}).sort((left, right) => right.time.localeCompare(left.time))

const nativeFetch = window.fetch.bind(window)
window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!url.includes('/.adm/rpc/')) return nativeFetch(input, init)

    const authorization = new Headers(init?.headers).get('authorization')
    if (authorization !== `Bearer ${demoSecret}`) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    if (url.endsWith('/auth_verify_v1')) return Response.json({ ok: true })
    if (url.endsWith('/audit_logs_v1')) {
        const request = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
            limit?: number
            offset?: number
            minLevel?: string
            module?: string
            from?: string
            to?: string
        }
        const filtered = records.filter((record) => {
            if (request.module && !record.module.toLowerCase().includes(request.module.toLowerCase())) return false
            if (
                request.minLevel &&
                ['fatal', 'error', 'warn', 'info', 'debug', 'trace'].indexOf(record.level) >
                    ['fatal', 'error', 'warn', 'info', 'debug', 'trace'].indexOf(request.minLevel)
            )
                return false
            const time = Date.parse(record.time)
            if (request.from && time < Date.parse(request.from)) return false
            if (request.to && time > Date.parse(request.to)) return false
            return true
        })
        const offset = request.offset ?? 0
        return Response.json({ records: filtered.slice(offset, offset + (request.limit ?? 100)), total: filtered.length })
    }
    return Response.json({ error: 'Unknown demo endpoint' }, { status: 404 })
}

const theme = createTheme()
createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <AdminApp modules={modules} />
        </ThemeProvider>
    </React.StrictMode>
)
