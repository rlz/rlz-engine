import { Box, Button, Dialog, DialogActions, DialogContent } from '@mui/material'
import React from 'react'

import { DialogTitleWithClose } from './dialog-title-with-close.js'

/** Displays a complete formatted JSON value without truncating it to table-cell dimensions. */
export function JsonValueDialog({ open, title, value, onClose }: { open: boolean; title: string; value: unknown; onClose: () => void }) {
    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
            <DialogTitleWithClose onClose={onClose}>{title}</DialogTitleWithClose>
            <DialogContent dividers sx={{ p: 0 }}>
                <Box
                    component="pre"
                    sx={{
                        m: 0,
                        p: 3,
                        maxHeight: 'min(60vh, 640px)',
                        overflow: 'auto',
                        whiteSpace: 'pre',
                        fontFamily: 'monospace',
                        fontSize: '0.875rem'
                    }}
                >
                    {JSON.stringify(value, null, 2)}
                </Box>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Close</Button>
            </DialogActions>
        </Dialog>
    )
}
