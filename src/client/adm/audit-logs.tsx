import {
    Alert,
    Box,
    Button,
    ButtonGroup,
    Checkbox,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    FormControlLabel,
    IconButton,
    Paper,
    Snackbar,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Tab,
    Tabs,
    Typography
} from '@mui/material'
import { ContentCopy } from '@mui/icons-material'
import { BarChart } from '@mui/x-charts/BarChart'
import React, { useCallback, useEffect, useState, useTransition } from 'react'
import { alpha, useTheme } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'

import { admRpcCall, type AdmAuthParam } from '../rpc.js'
import { DateTimeRangePicker } from './date-time-range-picker.js'
import { JsonValueDialog } from './json-value-dialog.js'
import { DialogTitleWithClose } from './dialog-title-with-close.js'

interface AuditEntry {
    id: number
    time: string
    level: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace'
    module: string
    type: string
    data?: Record<string, unknown>
    error?: { name: string; message: string; stack?: string }
}

interface AuditPage {
    records: AuditEntry[]
    total: number
}

interface AuditFilters {
    modules: string[]
    types: string[]
}

const logLevels: readonly AuditEntry['level'][] = ['fatal', 'error', 'warn', 'info', 'debug', 'trace']
const defaultColumnWidths = { time: 230, level: 90, module: 160, event: 180 }
const resizeScrollSpace = 320
const columnWidthsStorageKey = 'rlz-engine:adm:audit-log:column-widths:v1'

function AuditTimeline({ records, bucketCount, from, to }: { records: AuditEntry[]; bucketCount: number; from: string; to: string }) {
    const theme = useTheme()
    const height = 64
    const start = Date.parse(from)
    const end = Date.parse(to)
    const duration = end - start
    const counts = Array.from({ length: bucketCount }, () => 0)
    if (duration > 0) {
        for (const { time } of records) {
            const timestamp = Date.parse(time)
            if (!Number.isFinite(timestamp) || timestamp < start || timestamp > end) continue
            const index = Math.min(bucketCount - 1, Math.floor(((timestamp - start) / duration) * bucketCount))
            counts[index] += 1
        }
    }
    const maxCount = Math.max(0, ...counts)

    return (
        <Box sx={{ px: 1, pt: 0.5, borderBottom: 1, borderColor: 'divider' }}>
            <BarChart
                aria-label={`Audit records over time, maximum ${maxCount} records per interval`}
                height={height}
                margin={{ top: 8, right: 8, bottom: 0, left: 8 }}
                series={[{ data: counts, color: theme.palette.primary.main, id: 'audit-records' }]}
                xAxis={[
                    {
                        data: counts.map((_, index) => index),
                        scaleType: 'band',
                        height: 8,
                        disableTicks: true,
                        tickLabelInterval: () => false
                    }
                ]}
                yAxis={[{ min: 0, max: maxCount || 1, position: 'none' }]}
                slotProps={{ axisLine: { stroke: theme.palette.divider }, tooltip: { trigger: 'none' } }}
                sx={{ width: '100%' }}
            />
        </Box>
    )
}

function readColumnWidths(): Record<string, number> {
    if (typeof window === 'undefined') return defaultColumnWidths
    try {
        const stored: unknown = JSON.parse(window.localStorage.getItem(columnWidthsStorageKey) ?? '{}')
        if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return defaultColumnWidths
        const widths: Record<string, number> = { ...defaultColumnWidths }
        for (const [key, value] of Object.entries(stored)) {
            if (
                (Object.hasOwn(defaultColumnWidths, key) || key.startsWith('data:')) &&
                typeof value === 'number' &&
                Number.isFinite(value)
            ) {
                widths[key] = Math.min(2000, Math.max(72, value))
            }
        }
        return widths
    } catch {
        return defaultColumnWidths
    }
}

function toDateTimeLocal(date: Date): string {
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    return localDate.toISOString().slice(0, 19)
}

interface AuditLogRowProps {
    record: AuditEntry
    dataKeys: readonly string[]
    columnWidths: Record<string, number>
    selected: boolean
    selectionMode: boolean
    onSelect: (id: number, selected: boolean) => void
    onCopy: (record: AuditEntry) => void
    onShowJson: (key: string, value: unknown) => void
}

interface AuditLogRowCellsProps {
    record: AuditEntry
    dataKeys: readonly string[]
    columnWidths: Record<string, number>
    onShowJson: (key: string, value: unknown) => void
}

const AuditLogRowCells = React.memo(function AuditLogRowCells({ record, dataKeys, columnWidths, onShowJson }: AuditLogRowCellsProps) {
    return (
        <>
            <TableCell
                sx={{
                    width: columnWidths.time ?? 230,
                    overflow: 'hidden',
                    whiteSpace: 'pre',
                    textOverflow: 'ellipsis'
                }}
            >
                {new Date(record.time).toISOString()}
            </TableCell>
            <TableCell
                sx={{
                    width: columnWidths.level ?? 90,
                    overflow: 'hidden',
                    whiteSpace: 'pre',
                    textOverflow: 'ellipsis'
                }}
            >
                <Chip
                    size="small"
                    label={record.level}
                    color={record.level === 'error' || record.level === 'fatal' ? 'error' : record.level === 'warn' ? 'warning' : 'default'}
                />
            </TableCell>
            <TableCell
                sx={{
                    width: columnWidths.module ?? 160,
                    overflow: 'hidden',
                    whiteSpace: 'pre',
                    textOverflow: 'ellipsis'
                }}
            >
                {record.module}
            </TableCell>
            <TableCell
                sx={{
                    width: columnWidths.event ?? 180,
                    overflow: 'hidden',
                    whiteSpace: 'pre',
                    textOverflow: 'ellipsis'
                }}
            >
                {record.type}
            </TableCell>
            {dataKeys.map((key) => (
                <TableCell
                    key={key}
                    sx={{
                        width: columnWidths[`data:${key}`] ?? 180,
                        overflow: 'hidden',
                        whiteSpace: 'pre',
                        textOverflow: 'ellipsis'
                    }}
                >
                    {isJsonValue(record.data?.[key]) ? (
                        <Button
                            size="small"
                            onClick={() => onShowJson(key, record.data?.[key])}
                            sx={{
                                display: 'block',
                                minWidth: 0,
                                maxWidth: '100%',
                                px: 0,
                                overflow: 'hidden',
                                whiteSpace: 'pre',
                                textOverflow: 'ellipsis',
                                textTransform: 'none',
                                justifyContent: 'flex-start'
                            }}
                        >
                            {formatValue(record.data?.[key])}
                        </Button>
                    ) : (
                        formatValue(record.data?.[key])
                    )}
                </TableCell>
            ))}
            <TableCell aria-hidden="true" />
        </>
    )
})

const AuditLogRow = React.memo(function AuditLogRow({
    record,
    dataKeys,
    columnWidths,
    selected,
    selectionMode,
    onSelect,
    onCopy,
    onShowJson
}: AuditLogRowProps) {
    return (
        <TableRow hover>
            <TableCell padding="checkbox">
                {selectionMode ? (
                    <Checkbox
                        size="small"
                        aria-label={`Select audit entry ${record.id}`}
                        checked={selected}
                        onChange={(event) => onSelect(record.id, event.target.checked)}
                    />
                ) : (
                    <IconButton
                        size="small"
                        aria-label={`Copy audit entry ${record.id} as JSON`}
                        title="Copy entry JSON"
                        onClick={() => onCopy(record)}
                    >
                        <ContentCopy fontSize="inherit" />
                    </IconButton>
                )}
            </TableCell>
            <AuditLogRowCells record={record} dataKeys={dataKeys} columnWidths={columnWidths} onShowJson={onShowJson} />
        </TableRow>
    )
})

interface AuditRecordListProps {
    records: AuditEntry[]
    dataKeys: readonly string[]
    columnWidths: Record<string, number>
    tableWidth: number
    columnHeader: (columnId: string, label: string, defaultWidth: number) => React.ReactNode
    copyEntries: (entries: AuditEntry[]) => Promise<void>
}

function AuditRecordList({ records, dataKeys, columnWidths, tableWidth, columnHeader, copyEntries }: AuditRecordListProps) {
    // Keep selection local so checkbox updates do not rerender the filters or date controls.
    const [selectedIds, setSelectedIds] = useState<ReadonlySet<number>>(() => new Set())
    const [selectionMode, setSelectionMode] = useState(false)
    const [jsonValue, setJsonValue] = useState<{ key: string; value: unknown }>()
    const [, startTransition] = useTransition()
    const showJsonValue = useCallback((key: string, value: unknown) => setJsonValue({ key, value }), [])
    const visibleIds = React.useMemo(() => records.map(({ id }) => id), [records])
    const selectedVisibleRecords = React.useMemo(() => records.filter(({ id }) => selectedIds.has(id)), [records, selectedIds])
    const allVisibleSelected = selectedVisibleRecords.length > 0 && selectedVisibleRecords.length === visibleIds.length
    const selectRecord = useCallback((id: number, selected: boolean) => {
        setSelectedIds((current) => {
            if (current.has(id) === selected) return current
            const next = new Set(current)
            if (selected) next.add(id)
            else next.delete(id)
            return next
        })
    }, [])
    const selectVisibleRecords = useCallback(
        (selected: boolean) => {
            startTransition(() => {
                setSelectedIds((current) => {
                    const next = new Set(current)
                    for (const id of visibleIds) {
                        if (selected) next.add(id)
                        else next.delete(id)
                    }
                    return next
                })
            })
        },
        [startTransition, visibleIds]
    )
    const copyEntry = useCallback(
        (record: AuditEntry) => {
            void copyEntries([record])
        },
        [copyEntries]
    )

    return (
        <Stack sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1, px: 1, py: 0.5 }}>
                {selectionMode ? (
                    <>
                        <Button
                            size="small"
                            disabled={!selectedVisibleRecords.length}
                            onClick={() => void copyEntries(selectedVisibleRecords)}
                        >
                            Copy selected ({selectedVisibleRecords.length})
                        </Button>
                        <Button size="small" onClick={() => startTransition(() => setSelectionMode(false))}>
                            Done
                        </Button>
                    </>
                ) : (
                    <>
                        <Button size="small" disabled={!records.length} onClick={() => void copyEntries(records)}>
                            Copy all
                        </Button>
                        <Button size="small" onClick={() => startTransition(() => setSelectionMode(true))}>
                            Select
                        </Button>
                    </>
                )}
            </Stack>
            <Stack sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                <Table size="small" stickyHeader sx={{ tableLayout: 'fixed', width: tableWidth, minWidth: '100%' }}>
                    <colgroup>
                        <col style={{ width: '48px' }} />
                        <col style={{ width: `${columnWidths.time ?? 230}px` }} />
                        <col style={{ width: `${columnWidths.level ?? 90}px` }} />
                        <col style={{ width: `${columnWidths.module ?? 160}px` }} />
                        <col style={{ width: `${columnWidths.event ?? 180}px` }} />
                        {dataKeys.map((key) => (
                            <col key={key} style={{ width: `${columnWidths[`data:${key}`] ?? 180}px` }} />
                        ))}
                        <col style={{ width: `${resizeScrollSpace}px` }} />
                    </colgroup>
                    <TableHead>
                        <TableRow>
                            <TableCell padding="checkbox">
                                {selectionMode && (
                                    <Checkbox
                                        size="small"
                                        aria-label="Select all visible audit entries"
                                        checked={allVisibleSelected}
                                        indeterminate={selectedVisibleRecords.length > 0 && !allVisibleSelected}
                                        onChange={(event) => selectVisibleRecords(event.target.checked)}
                                    />
                                )}
                            </TableCell>
                            {columnHeader('time', 'Time', 230)}
                            {columnHeader('level', 'Level', 90)}
                            {columnHeader('module', 'Module', 160)}
                            {columnHeader('event', 'Event', 180)}
                            {dataKeys.map((key) => columnHeader(`data:${key}`, key, 180))}
                            <TableCell aria-hidden="true" />
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {records.map((record) => (
                            <AuditLogRow
                                key={record.id}
                                record={record}
                                dataKeys={dataKeys}
                                columnWidths={columnWidths}
                                selected={selectedIds.has(record.id)}
                                selectionMode={selectionMode}
                                onSelect={selectRecord}
                                onCopy={copyEntry}
                                onShowJson={showJsonValue}
                            />
                        ))}
                    </TableBody>
                </Table>
            </Stack>
            <JsonValueDialog
                open={jsonValue !== undefined}
                title={jsonValue?.key ?? 'JSON value'}
                value={jsonValue?.value}
                onClose={() => setJsonValue(undefined)}
            />
        </Stack>
    )
}

export function AuditLogs({ auth }: { auth: AdmAuthParam }) {
    const theme = useTheme()
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'))
    const isWide = useMediaQuery(theme.breakpoints.up('lg'))
    const isMedium = useMediaQuery(theme.breakpoints.between('md', 'lg'))
    const bucketCount = isWide ? 100 : isMedium ? 50 : 30
    const [initialRange] = useState(() => {
        const to = new Date()
        return { from: toDateTimeLocal(new Date(to.getTime() - 60 * 60 * 1000)), to: toDateTimeLocal(to) }
    })
    const [page, setPage] = useState<AuditPage>()
    const [availableFilters, setAvailableFilters] = useState<AuditFilters>({ modules: [], types: [] })
    const [filterDialogOpen, setFilterDialogOpen] = useState(false)
    const [filterTab, setFilterTab] = useState(0)
    const [level, setLevel] = useState<AuditEntry['level']>('trace')
    const [hoveredLevel, setHoveredLevel] = useState<string>()
    const [from, setFrom] = useState(initialRange.from)
    const [to, setTo] = useState(initialRange.to)
    const [filters, setFilters] = useState({
        level: 'trace',
        modules: [] as string[],
        types: [] as string[],
        from: initialRange.from,
        to: initialRange.to
    })
    const [error, setError] = useState('')
    const [columnWidths, setColumnWidths] = useState<Record<string, number>>(readColumnWidths)
    const [copyStatus, setCopyStatus] = useState<{ message: string; severity: 'success' | 'error' }>()

    useEffect(() => {
        try {
            window.localStorage.setItem(columnWidthsStorageKey, JSON.stringify(columnWidths))
        } catch {
            // Column resizing remains available for the current session if storage is unavailable.
        }
    }, [columnWidths])

    const load = useCallback(async () => {
        try {
            setError('')
            setPage(undefined)
            const query = {
                ...(filters.modules.length ? { module: filters.modules.join(',') } : {}),
                ...(filters.types.length ? { types: filters.types } : {}),
                ...(filters.from ? { from: new Date(filters.from).toISOString() } : {}),
                ...(filters.to ? { to: new Date(filters.to).toISOString() } : {}),
                ...(filters.level ? { minLevel: filters.level as AuditEntry['level'] } : {}),
                limit: 1000,
                offset: 0
            }
            const firstPage = await admRpcCall<typeof query, AuditPage>(auth, 'audit', 'logs', 1, query)
            const records = [...firstPage.records]
            for (let nextOffset = records.length; nextOffset < firstPage.total; nextOffset += query.limit) {
                const nextPage = await admRpcCall<typeof query, AuditPage>(auth, 'audit', 'logs', 1, { ...query, offset: nextOffset })
                if (!nextPage.records.length) break
                records.push(...nextPage.records)
            }
            setPage({ records, total: firstPage.total })
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to load audit records.')
        }
    }, [auth, filters])

    useEffect(() => {
        void load()
    }, [load])

    useEffect(() => {
        void admRpcCall<Record<string, never>, AuditFilters>(auth, 'audit', 'filters', 1, {})
            .then(setAvailableFilters)
            .catch((cause) => {
                setError(cause instanceof Error ? cause.message : 'Unable to load audit filters.')
            })
    }, [auth])

    const visibleRecords = page?.records ?? []
    const dataKeys = React.useMemo(() => [...new Set(visibleRecords.flatMap((record) => Object.keys(record.data ?? {})))], [visibleRecords])
    const tableWidth =
        48 +
        (columnWidths.time ?? 230) +
        (columnWidths.level ?? 90) +
        (columnWidths.module ?? 160) +
        (columnWidths.event ?? 180) +
        dataKeys.reduce((total, key) => total + (columnWidths[`data:${key}`] ?? 180), 0) +
        resizeScrollSpace
    const intervalMs = new Date(filters.to).getTime() - new Date(filters.from).getTime()
    const canShiftNewer = Number.isFinite(intervalMs) && intervalMs > 0 && new Date(filters.to).getTime() < Date.now()

    const startColumnResize = (event: React.MouseEvent, columnId: string, defaultWidth: number) => {
        event.preventDefault()
        const startX = event.clientX
        const initialWidth = columnWidths[columnId] ?? defaultWidth
        const onMouseMove = (moveEvent: MouseEvent) => {
            setColumnWidths((current) => ({ ...current, [columnId]: Math.max(72, initialWidth + moveEvent.clientX - startX) }))
        }
        const onMouseUp = () => {
            window.removeEventListener('mousemove', onMouseMove)
            window.removeEventListener('mouseup', onMouseUp)
        }
        window.addEventListener('mousemove', onMouseMove)
        window.addEventListener('mouseup', onMouseUp)
    }

    const columnHeader = (columnId: string, label: string, defaultWidth: number) => {
        const width = columnWidths[columnId] ?? defaultWidth
        return (
            <TableCell
                key={columnId}
                title={label}
                sx={{
                    width,
                    minWidth: width,
                    maxWidth: width,
                    position: 'sticky',
                    overflow: 'hidden',
                    whiteSpace: 'nowrap',
                    textOverflow: 'ellipsis'
                }}
            >
                {label}
                <Box
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={`Resize ${label} column`}
                    tabIndex={0}
                    onMouseDown={(event) => startColumnResize(event, columnId, defaultWidth)}
                    onKeyDown={(event) => {
                        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                        event.preventDefault()
                        setColumnWidths((current) => ({
                            ...current,
                            [columnId]: Math.max(72, width + (event.key === 'ArrowRight' ? 16 : -16))
                        }))
                    }}
                    sx={{
                        position: 'absolute',
                        top: 0,
                        right: 0,
                        width: 12,
                        height: '100%',
                        cursor: 'col-resize',
                        touchAction: 'none',
                        borderLeft: 1,
                        borderColor: 'divider',
                        bgcolor: 'background.paper',
                        '&::after': {
                            content: '""',
                            position: 'absolute',
                            top: '35%',
                            bottom: '35%',
                            left: 3,
                            width: 3,
                            borderLeft: 1,
                            borderRight: 1,
                            borderColor: 'text.disabled'
                        },
                        '&:hover, &:focus': { borderColor: 'primary.main', bgcolor: 'action.hover' },
                        '&:hover::after, &:focus::after': { borderColor: 'primary.main' }
                    }}
                />
            </TableCell>
        )
    }

    const shiftTimeRange = (direction: -1 | 1) => {
        if (!Number.isFinite(intervalMs) || intervalMs <= 0) return
        const shiftMs = intervalMs * direction
        const nextFrom = toDateTimeLocal(new Date(new Date(filters.from).getTime() + shiftMs))
        const nextTo = toDateTimeLocal(new Date(new Date(filters.to).getTime() + shiftMs))
        setFrom(nextFrom)
        setTo(nextTo)
        setFilters((current) => ({ ...current, from: nextFrom, to: nextTo }))
    }

    const copyEntries = useCallback(async (entries: AuditEntry[]) => {
        try {
            await navigator.clipboard.writeText(JSON.stringify(entries.length === 1 ? entries[0] : entries, null, 2))
            setCopyStatus({
                message: `Copied ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} as JSON.`,
                severity: 'success'
            })
        } catch {
            setCopyStatus({ message: 'Unable to copy JSON. Check clipboard permissions.', severity: 'error' })
        }
    }, [])

    const setFilterValues = (key: 'modules' | 'types', value: string, checked: boolean) => {
        setFilters((current) => ({
            ...current,
            [key]: checked ? [...current[key], value] : current[key].filter((item) => item !== value)
        }))
    }

    const filterList = (key: 'modules' | 'types', values: string[], label: string) => (
        <Stack spacing={0.25} sx={{ overflowY: 'auto', minHeight: 0, flex: 1, py: 0.5 }}>
            {values.length ? (
                values.map((value) => (
                    <FormControlLabel
                        key={value}
                        control={
                            <Checkbox
                                size="small"
                                checked={filters[key].includes(value)}
                                onChange={(event) => setFilterValues(key, value, event.target.checked)}
                            />
                        }
                        label={value}
                        sx={{ mx: 0, minHeight: 40, '& .MuiFormControlLabel-label': { overflowWrap: 'anywhere' } }}
                    />
                ))
            ) : (
                <Typography variant="body2" color="text.secondary" sx={{ p: 1 }}>
                    No {label.toLowerCase()} available
                </Typography>
            )}
        </Stack>
    )

    const filterSection = (key: 'modules' | 'types', values: string[], label: string) => (
        <Stack sx={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
                <Typography variant="subtitle2">{label}</Typography>
                <Stack direction="row" spacing={0.5}>
                    <Button
                        size="small"
                        onClick={() => {
                            setFilters((current) => ({ ...current, [key]: [] }))
                        }}
                    >
                        Clear
                    </Button>
                    <Button
                        size="small"
                        onClick={() => {
                            setFilters((current) => ({ ...current, [key]: values }))
                        }}
                    >
                        Select all
                    </Button>
                </Stack>
            </Stack>
            {filterList(key, values, label)}
        </Stack>
    )

    return (
        <Stack spacing={1} sx={{ height: { xs: 'calc(100dvh - 72px)', sm: 'calc(100dvh - 96px)' }, minHeight: 320, overflow: 'hidden' }}>
            <Paper variant="outlined" sx={{ p: 1, flexShrink: 0 }}>
                <Stack spacing={1}>
                    <DateTimeRangePicker
                        from={from}
                        to={to}
                        onApply={(range) => {
                            setFrom(range.from)
                            setTo(range.to)
                            setFilters((current) => ({ ...current, from: range.from, to: range.to }))
                        }}
                    />
                    <ButtonGroup
                        size="small"
                        aria-label="Log level filter"
                        onMouseLeave={() => setHoveredLevel(undefined)}
                        sx={{ alignSelf: 'flex-start' }}
                    >
                        {logLevels.map((value) => {
                            const currentIndex = logLevels.indexOf(level)
                            const hoverIndex =
                                hoveredLevel === undefined ? undefined : logLevels.indexOf(hoveredLevel as AuditEntry['level'])
                            const valueIndex = logLevels.indexOf(value)
                            const selected = valueIndex <= currentIndex
                            const previewSelected = hoverIndex !== undefined && valueIndex <= hoverIndex
                            const previewAdded = previewSelected && !selected
                            const previewRemoved = hoverIndex !== undefined && selected && !previewSelected
                            return (
                                <Button
                                    key={value}
                                    variant={selected ? 'contained' : 'outlined'}
                                    onClick={() => {
                                        setLevel(value)
                                        setFilters((current) => ({ ...current, level: value }))
                                    }}
                                    onMouseEnter={() => setHoveredLevel(value)}
                                    sx={{
                                        ...(previewAdded
                                            ? {
                                                  bgcolor: alpha(theme.palette.primary.main, 0.16),
                                                  color: 'primary.main',
                                                  '&:hover': { bgcolor: alpha(theme.palette.primary.main, 0.24) }
                                              }
                                            : {}),
                                        ...(previewRemoved ? { opacity: 0.45 } : {})
                                    }}
                                >
                                    {value}
                                </Button>
                            )
                        })}
                    </ButtonGroup>
                    <Button size="small" variant="outlined" onClick={() => setFilterDialogOpen(true)} sx={{ alignSelf: 'flex-start' }}>
                        Modules and types ({filters.modules.length + filters.types.length} selected)
                    </Button>
                </Stack>
            </Paper>
            <Dialog
                open={filterDialogOpen}
                onClose={() => setFilterDialogOpen(false)}
                fullScreen={isMobile}
                fullWidth
                maxWidth="md"
                slotProps={{ paper: { sx: { height: isMobile ? '100%' : 'min(80vh, 720px)' } } }}
            >
                <DialogTitleWithClose onClose={() => setFilterDialogOpen(false)}>Filter audit records</DialogTitleWithClose>
                <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
                    {isMobile ? (
                        <>
                            <Tabs
                                value={filterTab}
                                onChange={(_event, value: number) => setFilterTab(value)}
                                variant="fullWidth"
                                sx={{ flexShrink: 0 }}
                            >
                                <Tab label="Modules" />
                                <Tab label="Entry types" />
                            </Tabs>
                            {filterTab === 0
                                ? filterSection('modules', availableFilters.modules, 'Modules')
                                : filterSection('types', availableFilters.types, 'Entry types')}
                        </>
                    ) : (
                        <Stack direction="row" spacing={2} sx={{ flex: 1, minHeight: 0 }}>
                            {filterSection('modules', availableFilters.modules, 'Modules')}
                            {filterSection('types', availableFilters.types, 'Entry types')}
                        </Stack>
                    )}
                </DialogContent>
                <DialogActions sx={{ flexShrink: 0 }}>
                    <Button onClick={() => setFilterDialogOpen(false)}>Done</Button>
                </DialogActions>
            </Dialog>
            {error && <Alert severity="error">{error}</Alert>}
            <Paper variant="outlined" sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
                <AuditTimeline records={visibleRecords} bucketCount={bucketCount} from={filters.from} to={filters.to} />
                <AuditRecordList
                    records={visibleRecords}
                    dataKeys={dataKeys}
                    columnWidths={columnWidths}
                    tableWidth={tableWidth}
                    columnHeader={columnHeader}
                    copyEntries={copyEntries}
                />
                <Stack
                    direction="row"
                    spacing={1}
                    sx={{ alignItems: 'center', px: 1, py: 0.5, flexShrink: 0, borderTop: 1, borderColor: 'divider' }}
                >
                    <Typography variant="body2" color="text.secondary">
                        {page ? `${page.total} records` : 'Loading…'}
                    </Typography>
                    <Button size="small" disabled={!canShiftNewer} onClick={() => shiftTimeRange(1)}>
                        Newer
                    </Button>
                    <Button size="small" onClick={() => shiftTimeRange(-1)}>
                        Older
                    </Button>
                </Stack>
            </Paper>
            <Snackbar
                open={copyStatus !== undefined}
                autoHideDuration={2500}
                onClose={() => setCopyStatus(undefined)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
            >
                <Alert onClose={() => setCopyStatus(undefined)} severity={copyStatus?.severity} variant="filled">
                    {copyStatus?.message}
                </Alert>
            </Snackbar>
        </Stack>
    )
}

function isJsonValue(value: unknown): value is Record<string, unknown> | unknown[] {
    return value !== null && typeof value === 'object'
}

function formatValue(value: unknown): string {
    if (value === null || value === undefined) return ''
    if (typeof value === 'string') return value
    if (typeof value === 'object') return JSON.stringify(value) ?? ''
    if (typeof value === 'symbol') return value.description ?? ''
    if (typeof value === 'function') return value.name || '[Function]'
    if (typeof value === 'bigint') return value.toString()
    return JSON.stringify(value) ?? ''
}
