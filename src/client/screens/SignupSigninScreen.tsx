import { Visibility, VisibilityOff } from '@mui/icons-material'
import { Alert, Button, CircularProgress, IconButton, InputAdornment, Stack, Tab, Tabs, TextField, Typography } from '@mui/material'
import React, { type SubmitEvent, type JSX, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { z } from 'zod'

import { useAuthState } from '../state/auth.js'

export interface SignupSigninAuthClient {
    signup: (name: string, email: string, password: string) => Promise<void>
    signin: (name: string, password: string) => Promise<AuthResult>
    session: () => Promise<AuthResult>
}

interface AuthResult {
    id: string
    name: string
    email: string
    csrfToken: string
}

interface SignupSigninScreenProps {
    appName: string
    authClient: SignupSigninAuthClient
}

export function SignupSigninScreen({ appName, authClient }: SignupSigninScreenProps): JSX.Element {
    const location = useLocation()
    const navigate = useNavigate()
    const login = useAuthState((state) => state.login)
    const tab = location.pathname.substring(1)

    useEffect(() => {
        let active = true
        void authClient
            .session()
            .then((session) => {
                if (!active) return
                login(session.id, session.name, session.email, session.csrfToken)
                void navigate('/')
            })
            .catch(() => {})
        return () => {
            active = false
        }
    }, [authClient, login, navigate])

    return (
        <Stack sx={{ p: 1, gap: 1, maxWidth: '500px', mx: 'auto', mt: 10 }}>
            <Typography variant={'h3'} sx={{ textAlign: 'center' }}>
                {appName}
            </Typography>
            <Tabs
                value={tab}
                variant={'fullWidth'}
                onChange={(_, value: string) => {
                    void navigate(`/${value}`)
                }}
            >
                <Tab value={'signin'} label={'Signin'} />
                <Tab value={'signup'} label={'Signup'} />
            </Tabs>
            {tab === 'signup' && <AuthForm authClient={authClient} signup />}
            {tab === 'signin' && <AuthForm authClient={authClient} signup={false} />}
        </Stack>
    )
}

function PasswordField({
    label,
    value,
    onChange,
    autoComplete,
    error,
    helperText
}: {
    label: string
    value: string
    onChange: (value: string) => void
    autoComplete: string
    error?: boolean
    helperText?: string
}): JSX.Element {
    const [visible, setVisible] = useState(false)
    return (
        <TextField
            label={label}
            type={visible ? 'text' : 'password'}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            autoComplete={autoComplete}
            error={error}
            helperText={helperText}
            slotProps={{
                input: {
                    endAdornment: (
                        <InputAdornment position={'end'}>
                            <IconButton
                                aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
                                onClick={() => setVisible((previous) => !previous)}
                                edge={'end'}
                            >
                                {visible ? <VisibilityOff /> : <Visibility />}
                            </IconButton>
                        </InputAdornment>
                    )
                }
            }}
        />
    )
}

function AuthForm({ authClient, signup }: { authClient: SignupSigninAuthClient; signup: boolean }): JSX.Element {
    const navigate = useNavigate()
    const login = useAuthState((state) => state.login)
    const [name, setName] = useState('')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [confirmation, setConfirmation] = useState('')
    const [pending, setPending] = useState(false)
    const [error, setError] = useState('')
    const submitting = useRef(false)
    const valid =
        name !== '' &&
        password !== '' &&
        (!signup || (z.email().safeParse(email).success && password.length >= 12 && confirmation === password))

    async function submit(event: SubmitEvent<HTMLFormElement>): Promise<void> {
        event.preventDefault()
        if (!valid || submitting.current) return
        submitting.current = true
        setPending(true)
        setError('')
        try {
            if (signup) await authClient.signup(name, email, password)
            const session = await authClient.signin(name, password)
            login(session.id, session.name, session.email, session.csrfToken)
            void navigate('/')
        } catch {
            setError(
                signup
                    ? 'Registration or sign in failed. Please check your details and try again.'
                    : 'Sign in failed. Please check your details and try again.'
            )
        } finally {
            submitting.current = false
            setPending(false)
        }
    }

    return (
        <Stack
            component={'form'}
            onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
                void submit(event)
            }}
            noValidate
            sx={{ gap: 2, mt: 2 }}
        >
            <TextField label={'Name'} value={name} onChange={(event) => setName(event.target.value)} autoComplete={'username'} autoFocus />
            {signup && (
                <TextField
                    label={'E-mail'}
                    type={'email'}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete={'email'}
                    error={email !== '' && !z.email().safeParse(email).success}
                    helperText={'Required'}
                />
            )}
            <PasswordField
                label={'Password'}
                value={password}
                onChange={setPassword}
                autoComplete={signup ? 'new-password' : 'current-password'}
                error={signup && password !== '' && password.length < 12}
                helperText={signup ? 'Use at least 12 characters' : undefined}
            />
            {signup && (
                <PasswordField
                    label={'Confirm password'}
                    value={confirmation}
                    onChange={setConfirmation}
                    autoComplete={'new-password'}
                    error={confirmation !== '' && confirmation !== password}
                    helperText={confirmation !== '' && confirmation !== password ? 'Passwords do not match' : 'Required'}
                />
            )}
            {error && <Alert severity={'error'}>{error}</Alert>}
            <Button
                type={'submit'}
                variant={'contained'}
                fullWidth
                disabled={!valid || pending}
                sx={{ minHeight: 56 }}
                startIcon={pending ? <CircularProgress size={18} color={'inherit'} /> : undefined}
            >
                {signup ? 'Signup' : 'Signin'}
            </Button>
        </Stack>
    )
}
