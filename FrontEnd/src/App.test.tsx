import { act, render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { authService } from '@/services/api/authService'
import { resetAuth, setInitialized, setUser } from '@/store/slices/authSlice'
import { useAppDispatch } from '@/store/hooks'

const mockDispatch = vi.fn()

vi.mock('react-router-dom', () => ({
  RouterProvider: () => null,
}))

vi.mock('@/routes', () => ({
  default: {},
}))

vi.mock('@/store/hooks', () => ({
  useAppDispatch: vi.fn(),
}))

vi.mock('@/hooks/useCartSync', () => ({
  useCartSync: vi.fn(),
}))

vi.mock('@/hooks/useGuestCartMerge', () => ({
  useGuestCartMerge: vi.fn(),
}))

vi.mock('@/hooks/useRecentlyViewedMerge', () => ({
  useRecentlyViewedMerge: vi.fn(),
}))

vi.mock('@/services/api/authService', () => ({
  authService: {
    getCurrentUser: vi.fn(),
  },
}))

describe('App cross-tab authentication synchronization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    vi.mocked(useAppDispatch).mockReturnValue(mockDispatch)
  })

  it('ignores duplicate mode_studio_token storage events for the same token', async () => {
    render(<App />)

    await waitFor(() => {
      expect(mockDispatch).toHaveBeenCalledWith(setInitialized(true))
    })

    const userA = {
      id: '1',
      email: 'a@b.com',
      fullName: 'User A',
      role: 'customer' as const,
      status: 'active' as const,
    }
    vi.mocked(authService.getCurrentUser).mockResolvedValue(userA)

    localStorage.setItem('mode_studio_token', 'tok-1')
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'mode_studio_token',
          newValue: 'tok-1',
        }),
      )
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'mode_studio_token',
          newValue: 'tok-1',
        }),
      )
    })

    await waitFor(() => {
      expect(authService.getCurrentUser).toHaveBeenCalledTimes(1)
      expect(mockDispatch).toHaveBeenCalledWith(setUser(userA))
    })
  })

  it('aborts in-flight /auth/me and resets Redux user on cross-tab logout', async () => {
    localStorage.setItem('mode_studio_token', 'tok-1')
    let capturedSignal: AbortSignal | undefined

    const staleUser = {
      id: '1',
      email: 'a@b.com',
      fullName: 'Stale User',
      role: 'customer' as const,
      status: 'active' as const,
    }
    vi.mocked(authService.getCurrentUser).mockImplementation(
      (signal) =>
        new Promise((resolve) => {
          capturedSignal = signal
          setTimeout(() => {
            resolve(staleUser)
          }, 50)
        }),
    )

    render(<App />)

    await waitFor(() => {
      expect(authService.getCurrentUser).toHaveBeenCalledTimes(1)
    })

    localStorage.removeItem('mode_studio_token')
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'mode_studio_token',
          oldValue: 'tok-1',
          newValue: null,
        }),
      )
    })

    expect(capturedSignal?.aborted).toBe(true)
    expect(mockDispatch).toHaveBeenCalledWith(resetAuth())
    expect(mockDispatch).not.toHaveBeenCalledWith(setUser(staleUser))
  })

  it('prevents stale T1 /auth/me response from overwriting T2 after token switch', async () => {
    localStorage.setItem('mode_studio_token', 'tok-1')

    const userA = {
      id: '1',
      email: 'a@b.com',
      fullName: 'User A',
      role: 'customer' as const,
      status: 'active' as const,
    }
    const userB = {
      id: '2',
      email: 'b@b.com',
      fullName: 'User B',
      role: 'customer' as const,
      status: 'active' as const,
    }

    let resolveT1!: (user: typeof userA) => void
    let t1Signal: AbortSignal | undefined

    vi.mocked(authService.getCurrentUser)
      .mockImplementationOnce(
        (signal) =>
          new Promise((resolve) => {
            t1Signal = signal
            resolveT1 = resolve
          }),
      )
      .mockResolvedValueOnce(userB)

    render(<App />)

    await waitFor(() => {
      expect(authService.getCurrentUser).toHaveBeenCalledTimes(1)
    })

    localStorage.setItem('mode_studio_token', 'tok-2')
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'mode_studio_token',
          oldValue: 'tok-1',
          newValue: 'tok-2',
        }),
      )
    })

    expect(t1Signal?.aborted).toBe(true)

    // Even if T1 resolves late, it must not dispatch User A
    resolveT1(userA)

    await waitFor(() => {
      expect(mockDispatch).toHaveBeenCalledWith(setUser(userB))
    })

    expect(mockDispatch).not.toHaveBeenCalledWith(setUser(userA))
  })
})
