import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useUserStore } from './userStore';
import * as appBindings from '../../bindings/github.com/kodahq-cloud/api/app';

vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  GetCurrentUser: vi.fn(),
  UpdateProfile: vi.fn(),
  Logout: vi.fn(),
}));

describe('userStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUserStore.getState().clearUser();
  });

  it('initializes with default state', () => {
    const state = useUserStore.getState();
    expect(state.user).toBeNull();
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
  });

  it('sets user correctly', () => {
    const mockUser: any = { id: 'usr-1', email: 'test@example.com', name: 'Tester', timezone: 'Asia/Jakarta' };
    useUserStore.getState().setUser(mockUser);
    expect(useUserStore.getState().user).toEqual(mockUser);
  });

  it('updates user locally', () => {
    const mockUser: any = { id: 'usr-1', email: 'test@example.com', name: 'Tester', timezone: 'UTC' };
    useUserStore.getState().setUser(mockUser);

    useUserStore.getState().updateUserLocally({ timezone: 'Asia/Jakarta', name: 'New Name' });
    expect(useUserStore.getState().user?.timezone).toBe('Asia/Jakarta');
    expect(useUserStore.getState().user?.name).toBe('New Name');
    expect(useUserStore.getState().user?.email).toBe('test@example.com');
  });

  it('fetches current user successfully', async () => {
    const mockUser: any = { id: 'usr-2', email: 'user@domain.com', name: 'User 2' };
    vi.mocked(appBindings.GetCurrentUser).mockResolvedValueOnce(mockUser);

    const result = await useUserStore.getState().fetchCurrentUser();
    expect(result).toEqual(mockUser);
    expect(useUserStore.getState().user).toEqual(mockUser);
    expect(useUserStore.getState().isLoading).toBe(false);
  });

  it('handles fetch current user error', async () => {
    vi.mocked(appBindings.GetCurrentUser).mockRejectedValueOnce(new Error('Network error'));

    const result = await useUserStore.getState().fetchCurrentUser();
    expect(result).toBeNull();
    expect(useUserStore.getState().user).toBeNull();
    expect(useUserStore.getState().error).toBe('Network error');
  });

  it('saves profile and updates store with backend response', async () => {
    const initialUser: any = { id: 'usr-1', email: 'test@example.com', name: 'Old', timezone: 'UTC' };
    useUserStore.getState().setUser(initialUser);

    const updatedUser: any = { id: 'usr-1', email: 'test@example.com', name: 'New', timezone: 'Asia/Jakarta', language: 'id', theme: 'dark' };
    vi.mocked(appBindings.UpdateProfile).mockResolvedValueOnce(updatedUser);

    const result = await useUserStore.getState().saveProfile('New', 'Asia/Jakarta', 'id', 'dark');
    expect(result).toEqual(updatedUser);
    expect(useUserStore.getState().user?.timezone).toBe('Asia/Jakarta');
    expect(useUserStore.getState().user?.name).toBe('New');
  });

  it('clears user on logout', async () => {
    useUserStore.getState().setUser({ id: 'usr-1', email: 'test@example.com', name: 'Tester' });
    vi.mocked(appBindings.Logout).mockResolvedValueOnce();

    await useUserStore.getState().logout();
    expect(useUserStore.getState().user).toBeNull();
  });
});

