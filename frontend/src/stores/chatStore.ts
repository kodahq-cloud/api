import { compact } from '../lib/compact';
import { create } from 'zustand';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import {
  GetChatMessages,
  SendChatMessage,
  StartChatStream,
  StopChatStream,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import { EventsOn, EventsOff } from '../lib/wails';

interface ChatStoreState {
  isOpen: boolean;
  projectId: string | null;
  messages: domain.ChatMessage[];
  cursor: string;
  hasMore: boolean;
  isLoading: boolean;
  isLoadingOlder: boolean;
  isSending: boolean;
  isOnline: boolean;
  error: string | null;
  pendingMention: domain.ChatMention | null;

  // Actions
  openChat: (projectId: string) => Promise<void>;
  openChatWithMention: (projectId: string, mention: { id?: string; type: 'request' | 'folder' | 'user'; target_id: string; target_name: string; display: string }) => Promise<void>;
  clearPendingMention: () => void;
  closeChat: () => void;
  loadHistory: (projectId: string) => Promise<void>;
  loadOlderMessages: () => Promise<void>;
  sendMessage: (content: string, mentions: domain.ChatMention[]) => Promise<boolean>;
  addIncomingMessage: (msg: domain.ChatMessage) => void;
  setOnline: (online: boolean) => void;
}

let activeUnsubscribe: (() => void) | null = null;

export const useChatStore = create<ChatStoreState>((set, get) => ({
  isOpen: false,
  projectId: null,
  messages: [],
  cursor: '',
  hasMore: false,
  isLoading: false,
  isLoadingOlder: false,
  isSending: false,
  isOnline: true,
  error: null,
  pendingMention: null,

  openChatWithMention: async (projectId: string, mention: { id?: string; type: 'request' | 'folder' | 'user'; target_id: string; target_name: string; display: string }) => {
    set({
      pendingMention: {
        id: mention.id || '',
        type: mention.type,
        target_id: mention.target_id,
        target_name: mention.target_name,
        display: mention.display,
      } as any,
    });
    await get().openChat(projectId);
  },

  clearPendingMention: () => {
    set({ pendingMention: null });
  },

  openChat: async (projectId: string) => {
    const currentProjectId = get().projectId;
    
    // If switching projects or opening fresh
    if (activeUnsubscribe) {
      activeUnsubscribe();
      activeUnsubscribe = null;
    }
    if (currentProjectId && currentProjectId !== projectId) {
      try {
        await StopChatStream(currentProjectId);
      } catch (err) {
        console.warn('Failed to stop previous chat stream:', err);
      }
    }

    set({
      isOpen: true,
      projectId,
      messages: currentProjectId === projectId ? get().messages : [],
      cursor: '',
      hasMore: false,
      error: null,
    });

    // Start live gRPC stream
    try {
      await StartChatStream(projectId);
      const eventName = `chat:message:${projectId}`;
      EventsOff(eventName);
      activeUnsubscribe = EventsOn(eventName, (rawMsg: any) => {
        const msg: domain.ChatMessage = typeof rawMsg === 'string' ? JSON.parse(rawMsg) : rawMsg;
        get().addIncomingMessage(msg);
      });
    } catch (err) {
      console.warn('Failed to start chat stream:', err);
    }

    // Load initial history
    await get().loadHistory(projectId);
  },

  closeChat: () => {
    const { projectId } = get();
    if (activeUnsubscribe) {
      activeUnsubscribe();
      activeUnsubscribe = null;
    }
    if (projectId) {
      try {
        StopChatStream(projectId);
      } catch (err) {
        console.warn('Failed to stop chat stream:', err);
      }
    }
    set({ isOpen: false });
  },

  loadHistory: async (projectId: string) => {
    if (!get().isOnline) {
      return;
    }

    set({ isLoading: true, error: null });
    try {
      const page = await GetChatMessages(projectId, '', 50);
      set({
        messages: compact(page?.messages),
        cursor: page?.next_cursor || '',
        hasMore: Boolean(page?.has_more),
        isLoading: false,
      });
    } catch (err: any) {
      console.error('Failed to load chat history:', err);
      set({
        isLoading: false,
        error: err?.message || 'Failed to load messages',
      });
    }
  },

  loadOlderMessages: async () => {
    const { projectId, cursor, hasMore, isLoadingOlder, isOnline } = get();
    if (!projectId || !cursor || !hasMore || isLoadingOlder || !isOnline) {
      return;
    }

    set({ isLoadingOlder: true });
    try {
      const page = await GetChatMessages(projectId, cursor, 50);
      const olderMessages = compact(page?.messages);
      
      set((state) => {
        // De-duplicate messages by ID
        const existingIds = new Set(state.messages.map((m) => m.id));
        const newOlder = olderMessages.filter((m) => !existingIds.has(m.id));
        return {
          messages: [...newOlder, ...state.messages],
          cursor: page?.next_cursor || '',
          hasMore: Boolean(page?.has_more),
          isLoadingOlder: false,
        };
      });
    } catch (err) {
      console.error('Failed to load older chat messages:', err);
      set({ isLoadingOlder: false });
    }
  },

  sendMessage: async (content: string, mentions: domain.ChatMention[]): Promise<boolean> => {
    const { projectId, isOnline } = get();
    if (!projectId || !content.trim() || !isOnline) {
      return false;
    }

    set({ isSending: true, error: null });
    try {
      await SendChatMessage(projectId, content.trim(), mentions);
      set({ isSending: false });
      return true;
    } catch (err: any) {
      console.error('Failed to send chat message:', err);
      set({
        isSending: false,
        error: err?.message || 'Failed to send message',
      });
      return false;
    }
  },

  addIncomingMessage: (msg: domain.ChatMessage) => {
    if (!msg || !msg.id) return;
    set((state) => {
      // Don't add duplicate
      if (state.messages.some((m) => m.id === msg.id)) {
        return state;
      }
      return {
        messages: [...state.messages, msg],
      };
    });
  },

  setOnline: (online: boolean) => {
    const wasOffline = !get().isOnline && online;
    set({ isOnline: online });

    // If coming back online and chat is open, restart stream and refresh history
    if (wasOffline && get().isOpen && get().projectId) {
      const pId = get().projectId!;
      StartChatStream(pId).catch(console.warn);
      const eventName = `chat:message:${pId}`;
      EventsOff(eventName);
      activeUnsubscribe = EventsOn(eventName, (rawMsg: any) => {
        const msg: domain.ChatMessage = typeof rawMsg === 'string' ? JSON.parse(rawMsg) : rawMsg;
        get().addIncomingMessage(msg);
      });
      get().loadHistory(pId);
    }
  },
}));
