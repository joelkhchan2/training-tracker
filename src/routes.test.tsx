import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from './routes'

const { single, upsert } = vi.hoisted(() => ({ single: vi.fn(), upsert: vi.fn() }))
vi.mock('./lib/useAuth', () => ({ useAuth: () => ({ session: {}, user: { id: 'u1' }, loading: false }) }))
vi.mock('./data/supabase', () => ({ getSupabase: () => ({ from: () => ({ upsert, select: () => ({ eq: () => ({ single }) }) }) }) }))
vi.mock('./features/home/HomePage', () => ({ HomePage: () => <p>home screen</p> }))
vi.mock('./features/onboarding/OnboardingPage', () => ({ OnboardingPage: () => <p>onboarding screen</p> }))
vi.mock('./features/shell/AppLayout', async () => {
  const { Outlet } = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { AppLayout: () => <Outlet /> }
})

const app = () => render(<MemoryRouter><AppRoutes /></MemoryRouter>)

describe('sign-in gate', () => {
  beforeEach(() => { localStorage.clear(); single.mockReset(); upsert.mockReset(); upsert.mockResolvedValue({ error: null }) })

  it('sends a new account to onboarding', async () => {
    single.mockResolvedValue({ data: { onboarding_complete: false }, error: null })
    app()
    expect(await screen.findByText('onboarding screen')).toBeInTheDocument()
  })

  it('no signal is not mistaken for a new account: it offers a retry, never onboarding', async () => {
    single.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } })
    app()
    expect(await screen.findByText(/Can't reach the server/)).toBeInTheDocument()
    expect(screen.queryByText('onboarding screen')).not.toBeInTheDocument()
    single.mockResolvedValue({ data: { onboarding_complete: true }, error: null })
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('home screen')).toBeInTheDocument()
  })

  it('opens straight away without signal on a phone that has been set up before', async () => {
    single.mockResolvedValue({ data: { onboarding_complete: true }, error: null })
    const { unmount } = app()
    await waitFor(() => expect(screen.getByText('home screen')).toBeInTheDocument())
    unmount()
    single.mockRejectedValue(new Error('offline'))
    app()
    expect(screen.getByText('home screen')).toBeInTheDocument()
  })
})
