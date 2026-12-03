import { create } from 'zustand';
import type { User } from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { GetCurrentUser, UpdateProfile, Logout } from '../../bindings/github.com/kodahq-cloud/api/app';
import { setSentryUser, clearSentryUser } from '../utils/sentry';

export interface UserStoreState {
  user: User | null;
  isLoading: boolean;
  error: string | null;

  // Actions
  setUser: (user: User | null) => void;
  updateUserLocally: (partial: Partial<User>) => void;
  fetchCurrentUser: () => Promise<User | null>;
  saveProfile: (name: string, timezone: string, language: string, theme: string) => Promise<User | null>;
  logout: () => Promise<void>;
  clearUser: () => void;
}

export const useUserStore = create<UserStoreState>((set, get) => ({
  user: null,
  isLoading: false,
  error: null,

  setUser: (user: User | null) => {
    set({ user, error: null });
    setSentryUser(user);
  },

  updateUserLocally: (partial: Partial<User>) => {
    const current = get().user;
    if (current) {
      const updated = { ...current, ...partial };
      set({ user: updated });
      setSentryUser(updated);
    }
  },

  fetchCurrentUser: async () => {
    set({ isLoading: true, error: null });
    try {
      if (typeof GetCurrentUser === 'function') {
        const u = await GetCurrentUser();
        if (u && u.email) {
          set({ user: u, isLoading: false });
          return u;
        }
      }
      set({ user: null, isLoading: false });
      return null;
    } catch (err: any) {
      set({ error: err?.message || 'Failed to fetch current user', isLoading: false });
      return null;
    }
  },

  saveProfile: async (name: string, timezone: string, language: string, theme: string) => {
    const currentUser = get().user;
    const trimmedName = name.trim() || currentUser?.name || '';
    const trimmedTimezone = timezone.trim() || currentUser?.timezone || 'UTC';
    const trimmedLang = language.trim() || currentUser?.language || 'en';
    const trimmedTheme = theme.trim() || currentUser?.theme || 'system';

    try {
      if (typeof UpdateProfile === 'function') {
        const updated = await UpdateProfile(trimmedName, trimmedTimezone, trimmedLang, trimmedTheme);
        if (updated) {
          set({ user: updated, error: null });
          return updated;
        }
      }

      // Fallback local update if offline or UpdateProfile returns empty
      if (currentUser) {
        const fallbackUser: User = {
          ...currentUser,
          name: trimmedName,
          timezone: trimmedTimezone,
          language: trimmedLang,
          theme: trimmedTheme,
        };
        set({ user: fallbackUser, error: null });
        return fallbackUser;
      }
      return null;
    } catch (err: any) {
      set({ error: err?.message || 'Failed to update profile' });
      throw err;
    }
  },

  logout: async () => {
    try {
      if (typeof Logout === 'function') {
        await Logout();
      }
    } catch (err) {
      console.warn('Logout error:', err);
    } finally {
      clearSentryUser();
      set({ user: null, error: null });
    }
  },

  clearUser: () => {
    clearSentryUser();
    set({ user: null, error: null });
  },
}));

