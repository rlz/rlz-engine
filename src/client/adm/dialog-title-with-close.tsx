import { Close } from '@mui/icons-material'
import { DialogTitle, IconButton } from '@mui/material'
import React from 'react'
import type { ReactNode } from 'react'

export function DialogTitleWithClose({ children, onClose }: { children: ReactNode; onClose: () => void }) {
    return (
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            {children}
            <IconButton aria-label="Close dialog" onClick={onClose} edge="end">
                <Close />
            </IconButton>
        </DialogTitle>
    )
}
