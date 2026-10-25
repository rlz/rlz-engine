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
const theme = createTheme()
const root = document.getElementById('root')!
const loginObserver = new MutationObserver(() => {
    const input = root.querySelector<HTMLInputElement>('input[type="password"]')
    if (!input) return

    loginObserver.disconnect()
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    valueSetter?.call(input, demoSecret)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    window.setTimeout(() => input.form?.requestSubmit(), 0)
})
loginObserver.observe(root, { childList: true, subtree: true })

createRoot(root).render(
    <React.StrictMode>
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <AdminApp modules={modules} />
        </ThemeProvider>
    </React.StrictMode>
)
