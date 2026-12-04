import { compact } from '../lib/compact';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useChatStore } from '../stores/chatStore';
import { useWorkspaceAccess } from '../contexts/WorkspaceAccess';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { GetProjectMembers, GetRequests, GetFolders } from '../../bindings/github.com/kodahq-cloud/api/app';

interface ProjectChatPanelProps {
  isOpen: boolean;
  onClose: () => void;
  projectName: string;
  projectId: string;
  workspaceId: string;
  currentUser: any;
  requests?: Array<{ id: string; name: string }>;
  folders?: Array<{ id: string; name: string }>;
  onRequestClick?: (requestId: string) => void;
  onFolderClick?: (folderId: string) => void;
}

const COMMON_EMOJIS = [
  '😀', '😂', '😍', '🥰', '😎', '🤩', '🤔', '🙌', '👍', '👎',
  '🔥', '🚀', '🎉', '✨', '💯', '❤️', '💡', '⚡', '👀', '🤝',
  '👏', '💪', '🙏', '🥳', '😭', '🤯', '😬', '🤐', '🥱', '😴',
  '☕', '🍕', '🍻', '🎯', '🏆', '⭐', '🌟', '📦', '🏷️', '🛠️',
  '✅', '❌', '⚠️', '🚨', '📌', '🔍', '💬', '📢', '🤖', '💻',
];

interface AutocompleteItem {
  id: string;
  type: 'user' | 'request' | 'folder';
  name: string;
  display: string;
  subtext?: string;
}

export const ProjectChatPanel: React.FC<ProjectChatPanelProps> = ({
  isOpen,
  onClose,
  projectName,
  projectId,
  workspaceId,
  currentUser,
  requests: initialRequests = [],
  folders: initialFolders = [],
  onRequestClick,
  onFolderClick,
}) => {
  const { readOnly: workspaceReadOnly } = useWorkspaceAccess();
  const {
    messages,
    hasMore,
    isLoading,
    isLoadingOlder,
    isSending,
    isOnline,
    error,
    pendingMention,
    clearPendingMention,
    loadOlderMessages,
    sendMessage,
  } = useChatStore();

  const [inputContent, setInputContent] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [projectMembers, setProjectMembers] = useState<domain.ProjectMemberDetail[]>([]);
  const [loadedRequests, setLoadedRequests] = useState<Array<{ id: string; name: string }>>(initialRequests);
  const [loadedFolders, setLoadedFolders] = useState<Array<{ id: string; name: string }>>(initialFolders);
  const [autocompleteItems, setAutocompleteItems] = useState<AutocompleteItem[]>([]);
  const [activeAutocompleteIdx, setActiveAutocompleteIdx] = useState(0);
  const [autocompletePrefix, setAutocompletePrefix] = useState<'@' | '#' | null>(null);
  const [autocompleteQuery, setAutocompleteQuery] = useState('');
  const [trackedMentions, setTrackedMentions] = useState<domain.ChatMention[]>([]);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isAutoScrollLockedRef = useRef(false);

  // Consume pending mention if triggered via right-click "Add to Chat"
  useEffect(() => {
    if (isOpen && pendingMention) {
      setInputContent((prev) => {
        const separator = prev && !prev.endsWith(' ') ? ' ' : '';
        return `${prev}${separator}${pendingMention.display} `;
      });
      setTrackedMentions((prev) => [
        ...prev.filter((m) => m.target_id !== pendingMention.target_id),
        pendingMention,
      ]);
      clearPendingMention();
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          const len = textareaRef.current.value.length;
          textareaRef.current.setSelectionRange(len, len);
        }
      }, 50);
    }
  }, [isOpen, pendingMention, clearPendingMention]);

  // Sync initial props
  useEffect(() => {
    if (initialRequests.length > 0) setLoadedRequests(initialRequests);
  }, [initialRequests]);

  useEffect(() => {
    if (initialFolders.length > 0) setLoadedFolders(initialFolders);
  }, [initialFolders]);

  // Fetch project members for @mention autocomplete
  const fetchMembers = useCallback(async () => {
    if (!workspaceId || !projectId || !isOnline) return;
    try {
      const res = await GetProjectMembers(workspaceId, projectId);
      if (res && res.members) {
        setProjectMembers(compact(res.members).filter((m) => m.has_access));
      }
    } catch (err) {
      console.warn('Failed to fetch project members for chat mentions:', err);
    }
  }, [workspaceId, projectId, isOnline]);

  // Fetch requests and folders for # autocomplete if not provided via props
  const fetchEntities = useCallback(async () => {
    if (!projectId) return;
    try {
      const [rawReqs, rawFolders] = await Promise.all([
        GetRequests(projectId).catch(() => []),
        GetFolders(projectId).catch(() => []),
      ]);
      if (rawReqs && rawReqs.length > 0) {
        setLoadedRequests(rawReqs.map((r: any) => ({ id: r.id, name: r.name || 'Untitled Request' })));
      }
      if (rawFolders && rawFolders.length > 0) {
        setLoadedFolders(rawFolders.map((f: any) => ({ id: f.id, name: f.name || 'Untitled Folder' })));
      }
    } catch (err) {
      console.warn('Failed to fetch requests/folders for chat mentions:', err);
    }
  }, [projectId]);

  useEffect(() => {
    if (isOpen) {
      fetchMembers();
      fetchEntities();
    }
  }, [isOpen, fetchMembers, fetchEntities]);

  // Handle scroll and infinite scroll trigger for older messages
  const handleScroll = () => {
    const el = messagesContainerRef.current;
    if (!el) return;

    // Check if user is near top (within 50px) to load older messages
    if (el.scrollTop < 50 && hasMore && !isLoadingOlder && !isLoading) {
      const prevScrollHeight = el.scrollHeight;
      const prevScrollTop = el.scrollTop;

      loadOlderMessages().then(() => {
        // Keep scroll position relative to content
        requestAnimationFrame(() => {
          if (messagesContainerRef.current) {
            const newScrollHeight = messagesContainerRef.current.scrollHeight;
            messagesContainerRef.current.scrollTop = prevScrollTop + (newScrollHeight - prevScrollHeight);
          }
        });
      });
    }

    // Determine if auto-scroll should be locked (user scrolled up)
    const isAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    isAutoScrollLockedRef.current = !isAtBottom;
  };

  // Scroll to bottom on initial load or new messages (if not locked)
  useEffect(() => {
    if (!isAutoScrollLockedRef.current && messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
    }
  }, [messages.length]);

  // Detect @ and # for autocomplete
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setInputContent(value);

    const cursorPos = e.target.selectionStart || 0;
    const textBeforeCursor = value.slice(0, cursorPos);
    const match = textBeforeCursor.match(/([@#])([\w.-]*)$/);

    if (match) {
      const prefix = match[1] as '@' | '#';
      const query = match[2].toLowerCase();
      setAutocompletePrefix(prefix);
      setAutocompleteQuery(query);
      setActiveAutocompleteIdx(0);

      if (prefix === '@') {
        // Exclude current user from mention list: user cannot mention oneself
        const currentUserId = currentUser?.id || currentUser?.user_id;
        const currentUserEmail = (currentUser?.email || '').toLowerCase();

        const matchingUsers: AutocompleteItem[] = projectMembers
          .filter((m) => {
            // Do not allow mentioning oneself
            if (currentUserId && m.user_id === currentUserId) return false;
            if (currentUserEmail && m.email && m.email.toLowerCase() === currentUserEmail) return false;
            return m.name.toLowerCase().includes(query) || (m.email && m.email.toLowerCase().includes(query));
          })
          .map((m) => ({
            id: m.user_id,
            type: 'user',
            name: m.name,
            display: `@${m.name.replace(/\s+/g, '_')}`,
            subtext: m.email,
          }));
        setAutocompleteItems(matchingUsers);
      } else {
        // '#' prefix -> requests and folders
        const matchingRequests: AutocompleteItem[] = loadedRequests
          .filter((r) => r.name.toLowerCase().includes(query))
          .map((r) => ({
            id: r.id,
            type: 'request',
            name: r.name,
            display: `#${r.name.replace(/\s+/g, '_')}`,
            subtext: 'API Request',
          }));

        const matchingFolders: AutocompleteItem[] = loadedFolders
          .filter((f) => f.name.toLowerCase().includes(query))
          .map((f) => ({
            id: f.id,
            type: 'folder',
            name: f.name,
            display: `#${f.name.replace(/\s+/g, '_')}`,
            subtext: 'Folder',
          }));

        setAutocompleteItems([...matchingRequests, ...matchingFolders]);
      }
    } else {
      setAutocompletePrefix(null);
      setAutocompleteItems([]);
    }
  };

  // Insert autocomplete mention
  const selectAutocompleteItem = (item: AutocompleteItem) => {
    if (!textareaRef.current) return;
    const cursorPos = textareaRef.current.selectionStart || 0;
    const textBeforeCursor = inputContent.slice(0, cursorPos);
    const textAfterCursor = inputContent.slice(cursorPos);

    const prefixMatch = textBeforeCursor.match(/([@#])([\w.-]*)$/);
    if (!prefixMatch) return;

    const replaceStartIndex = cursorPos - prefixMatch[0].length;
    const newText =
      inputContent.slice(0, replaceStartIndex) + item.display + ' ' + textAfterCursor;

    setInputContent(newText);
    setAutocompletePrefix(null);
    setAutocompleteItems([]);

    // Track mention metadata
    setTrackedMentions((prev) => [
      ...prev.filter((m) => m.target_id !== item.id),
      {
        id: '',
        type: item.type,
        target_id: item.id,
        target_name: item.name,
        display: item.display,
      },
    ]);

    setTimeout(() => {
      if (textareaRef.current) {
        const nextPos = replaceStartIndex + item.display.length + 1;
        textareaRef.current.setSelectionRange(nextPos, nextPos);
        textareaRef.current.focus();
      }
    }, 0);
  };

  // Keyboard navigation for autocomplete & send
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (autocompleteItems.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveAutocompleteIdx((prev) => (prev + 1) % autocompleteItems.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveAutocompleteIdx((prev) => (prev - 1 + autocompleteItems.length) % autocompleteItems.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        selectAutocompleteItem(autocompleteItems[activeAutocompleteIdx]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setAutocompleteItems([]);
        setAutocompletePrefix(null);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Send message
  const handleSend = async () => {
    if (!inputContent.trim() || isSending || !isOnline || workspaceReadOnly) return;

    const content = inputContent.trim();
    // Filter active mentions that exist in content
    const activeMentions = trackedMentions.filter((m) => content.includes(m.display));

    const success = await sendMessage(content, activeMentions);
    if (success) {
      setInputContent('');
      setTrackedMentions([]);
      setShowEmojiPicker(false);
      isAutoScrollLockedRef.current = false;
      setTimeout(() => {
        if (messagesContainerRef.current) {
          messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
        }
      }, 50);
    }
  };

  // Insert emoji
  const handleInsertEmoji = (emoji: string) => {
    if (!textareaRef.current) return;
    const cursorPos = textareaRef.current.selectionStart || inputContent.length;
    const newText = inputContent.slice(0, cursorPos) + emoji + inputContent.slice(cursorPos);
    setInputContent(newText);
    setTimeout(() => {
      if (textareaRef.current) {
        const nextPos = cursorPos + emoji.length;
        textareaRef.current.setSelectionRange(nextPos, nextPos);
        textareaRef.current.focus();
      }
    }, 0);
  };

  // Render message content with interactive chips
  const renderMessageContent = (msg: domain.ChatMessage) => {
    const text = msg.content || '';
    const mentions = compact(msg.mentions);

    if (!mentions.length) {
      return <span className="whitespace-pre-wrap break-words">{text}</span>;
    }

    // Build tokens by splitting on mention displays
    const mentionDisplays = mentions.map((m) => m.display).filter(Boolean);
    if (!mentionDisplays.length) {
      return <span className="whitespace-pre-wrap break-words">{text}</span>;
    }

    // Escape regex characters
    const pattern = new RegExp(`(${mentionDisplays.map((d) => d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
    const parts = text.split(pattern);

    return (
      <span className="whitespace-pre-wrap break-words">
        {parts.map((part, idx) => {
          const matchedMention = mentions.find((m) => m.display === part);
          if (!matchedMention) {
            return <React.Fragment key={idx}>{part}</React.Fragment>;
          }

          if (matchedMention.type === 'user') {
            return (
              <span
                key={idx}
                className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded text-[11px] font-semibold bg-primary/10 text-primary border border-primary/20 select-none align-baseline"
                title={`User: ${matchedMention.target_name}`}
              >
                {part}
              </span>
            );
          }

          if (matchedMention.type === 'request') {
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onRequestClick?.(matchedMention.target_id)}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20 transition-colors select-none cursor-pointer align-baseline"
                title={`Open API Request: ${matchedMention.target_name}`}
              >
                <span className="material-symbols-outlined text-[12px]">send</span>
                {part}
              </button>
            );
          }

          if (matchedMention.type === 'folder') {
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onFolderClick?.(matchedMention.target_id)}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded text-[11px] font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20 hover:bg-amber-500/20 transition-colors select-none cursor-pointer align-baseline"
                title={`Open Folder: ${matchedMention.target_name}`}
              >
                <span className="material-symbols-outlined text-[12px]">folder</span>
                {part}
              </button>
            );
          }

          return <React.Fragment key={idx}>{part}</React.Fragment>;
        })}
      </span>
    );
  };

  // Format timestamp helper
  const formatTimestamp = (dateStr: string) => {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  if (!isOpen) return null;

  return (
    <aside
      aria-label="Project Chat Panel"
      className="fixed inset-y-0 right-0 w-[40vw] min-w-[380px] max-w-[720px] bg-surface-container-low border-l border-outline-variant/60 shadow-2xl z-40 flex flex-col animate-slide-in select-none"
    >
      {/* Header */}
      <div className="h-12 px-4 border-b border-outline-variant/60 flex items-center justify-between bg-surface-container shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
            <span className="material-symbols-outlined text-[18px]">forum</span>
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-on-surface truncate">
              {projectName ? `${projectName} Chat` : 'Project Chat'}
            </h3>
            <div className="flex items-center gap-1.5 text-[10px] text-on-surface-variant">
              {isOnline ? (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                  <span className="text-emerald-400 font-medium">Real-time Encrypted</span>
                </>
              ) : (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-error"></span>
                  <span className="text-error font-medium">Offline</span>
                </>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close Chat"
          className="p-1.5 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest rounded-lg transition-colors cursor-pointer"
        >
          <span className="material-symbols-outlined text-[18px]">close</span>
        </button>
      </div>

      {/* Messages List Area */}
      <div
        ref={messagesContainerRef}
        onScroll={handleScroll}
        className={`flex-1 overflow-y-auto p-4 space-y-3 relative ${
          !isOnline ? 'opacity-70' : ''
        }`}
      >
        {/* Loading spinner for older messages */}
        {isLoadingOlder && (
          <div className="py-2 flex items-center justify-center gap-2 text-on-surface-variant text-xs">
            <span className="material-symbols-outlined animate-spin text-[16px] text-primary">
              progress_activity
            </span>
            <span>Loading older messages...</span>
          </div>
        )}

        {/* Beginning of conversation divider */}
        {!hasMore && !isLoading && messages.length > 0 && (
          <div className="py-3 flex items-center gap-2 justify-center text-on-surface-variant/60 text-[10px] uppercase tracking-wider font-semibold">
            <div className="h-px bg-outline-variant/40 flex-1"></div>
            <span>Beginning of conversation</span>
            <div className="h-px bg-outline-variant/40 flex-1"></div>
          </div>
        )}

        {/* Empty state when no messages */}
        {!isLoading && messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-on-surface-variant">
            <div className="w-12 h-12 rounded-2xl bg-surface-container flex items-center justify-center mb-3 text-primary/40 border border-outline-variant/60">
              <span className="material-symbols-outlined text-[28px]">chat_bubble_outline</span>
            </div>
            <p className="text-xs font-semibold text-on-surface">No messages yet</p>
            <p className="text-[11px] text-on-surface-variant/80 mt-1 max-w-xs">
              Be the first to say hello, ask a question, or mention a team member with <code className="text-primary font-mono font-bold">@</code> or request with <code className="text-emerald-400 font-mono font-bold">#</code>.
            </p>
          </div>
        )}

        {/* Initial loading state */}
        {isLoading && messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-on-surface-variant gap-2">
            <span className="material-symbols-outlined animate-spin text-primary text-[28px]">
              progress_activity
            </span>
            <span className="text-xs">Loading encrypted conversation...</span>
          </div>
        )}

        {/* Message bubbles */}
        {messages.map((msg) => {
          const isMe = currentUser && (msg.sender_id === currentUser.id || msg.sender_name === currentUser.name);

          return (
            <div
              key={msg.id}
              className={`flex gap-2.5 items-start ${isMe ? 'flex-row-reverse' : 'flex-row'}`}
            >
              {/* Avatar */}
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 border select-none ${
                  isMe
                    ? 'bg-primary/20 border-primary/30 text-primary'
                    : 'bg-surface-container-highest border-outline-variant text-on-surface'
                }`}
                title={msg.sender_name}
              >
                {msg.sender_name ? msg.sender_name.charAt(0).toUpperCase() : 'U'}
              </div>

              {/* Bubble & Metadata */}
              <div className={`max-w-[78%] flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                <div className="flex items-center gap-1.5 mb-1 px-1 text-[10px] text-on-surface-variant">
                  <span className="font-semibold text-on-surface truncate max-w-[120px]">
                    {isMe ? 'You' : msg.sender_name}
                  </span>
                  <span>•</span>
                  <span>{formatTimestamp(msg.created_at)}</span>
                </div>

                <div
                  className={`px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed shadow-sm ${
                    isMe
                      ? 'bg-primary text-on-primary rounded-tr-xs'
                      : 'bg-surface-container-high text-on-surface border border-outline-variant/60 rounded-tl-xs'
                  }`}
                >
                  {renderMessageContent(msg)}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Offline State Banner in Panel */}
      {!isOnline && (
        <div className="p-4 m-3 bg-error/10 border border-error/30 rounded-2xl flex items-center gap-3 text-on-surface select-none animate-fade-in">
          <span className="material-symbols-outlined text-error text-[24px] shrink-0">cloud_off</span>
          <div>
            <p className="text-xs font-bold text-error">You are currently offline</p>
            <p className="text-[11px] text-on-surface-variant mt-0.5">
              Live chat is available when connected to the server.
            </p>
          </div>
        </div>
      )}

      {/* Error alert banner */}
      {error && isOnline && (
        <div className="px-4 py-2 bg-error/10 border-t border-error/20 text-error text-[11px] flex items-center justify-between">
          <span>{error}</span>
        </div>
      )}

      {/* Autocomplete Popover */}
      {autocompleteItems.length > 0 && isOnline && (
        <div className="mx-3 mb-1 max-h-48 overflow-y-auto bg-surface-container-highest border border-outline-variant rounded-xl shadow-xl z-50 p-1 divide-y divide-outline-variant/40 animate-fade-in">
          {autocompleteItems.map((item, idx) => (
            <button
              key={`${item.type}-${item.id}`}
              type="button"
              onClick={() => selectAutocompleteItem(item)}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                idx === activeAutocompleteIdx
                  ? 'bg-primary text-on-primary font-semibold'
                  : 'text-on-surface hover:bg-surface-container-high'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-[14px] shrink-0">
                  {item.type === 'user' ? 'person' : item.type === 'request' ? 'send' : 'folder'}
                </span>
                <span className="truncate">{item.name}</span>
              </div>
              {item.subtext && (
                <span
                  className={`text-[10px] ml-2 truncate shrink-0 ${
                    idx === activeAutocompleteIdx ? 'text-on-primary/80' : 'text-on-surface-variant'
                  }`}
                >
                  {item.subtext}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Emoji Picker Popover */}
      {showEmojiPicker && isOnline && (
        <div className="mx-3 mb-2 p-2.5 bg-surface-container-high border border-outline-variant rounded-2xl shadow-xl z-50 animate-fade-in">
          <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-outline-variant/60">
            <span className="text-[11px] font-bold text-on-surface uppercase tracking-wider">
              Quick Emojis
            </span>
            <button
              type="button"
              onClick={() => setShowEmojiPicker(false)}
              className="text-on-surface-variant hover:text-on-surface p-0.5 rounded cursor-pointer"
            >
              <span className="material-symbols-outlined text-[14px]">close</span>
            </button>
          </div>
          <div className="grid grid-cols-10 gap-1 max-h-36 overflow-y-auto pr-0.5">
            {COMMON_EMOJIS.map((emoji, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleInsertEmoji(emoji)}
                className="w-7 h-7 flex items-center justify-center text-base hover:bg-surface-container-highest rounded-lg transition-transform hover:scale-120 cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Input Area */}
      {isOnline && (
        <div className="p-3 border-t border-outline-variant/60 bg-surface-container shrink-0">
          <div className="flex items-end gap-2 bg-surface-container-low border border-outline-variant focus-within:border-primary rounded-2xl p-2 transition-colors shadow-inner">
            {/* Emoji toggle button */}
            <button
              type="button"
              onClick={() => setShowEmojiPicker(!showEmojiPicker)}
              className={`p-1.5 rounded-xl transition-colors cursor-pointer shrink-0 ${
                showEmojiPicker
                  ? 'bg-primary/20 text-primary'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
              }`}
              title="Insert Emoji"
            >
              <span className="material-symbols-outlined text-[18px]">sentiment_satisfied</span>
            </button>

            {/* Textarea */}
            <textarea
              ref={textareaRef}
              rows={1}
              value={inputContent}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              disabled={workspaceReadOnly}
              placeholder={workspaceReadOnly ? 'Read-only: subscription ended' : 'Write a message... (@mention, #request, #folder)'}
              className="flex-1 bg-transparent text-xs text-on-surface placeholder:text-on-surface-variant/60 resize-none focus:outline-none max-h-28 min-h-[24px] py-1 leading-relaxed"
            />

            {/* Send Button */}
            <button
              type="button"
              disabled={!inputContent.trim() || isSending || workspaceReadOnly}
              onClick={handleSend}
              className={`p-1.5 rounded-xl flex items-center justify-center transition-all shrink-0 cursor-pointer ${
                inputContent.trim() && !isSending && !workspaceReadOnly
                  ? 'bg-primary text-on-primary shadow-sm hover:bg-primary/90'
                  : 'bg-surface-container-high text-on-surface-variant/40 cursor-not-allowed'
              }`}
              title="Send Message (Enter)"
            >
              {isSending ? (
                <span className="material-symbols-outlined text-[18px] animate-spin">
                  progress_activity
                </span>
              ) : (
                <span className="material-symbols-outlined text-[18px]">send</span>
              )}
            </button>
          </div>
        </div>
      )}
    </aside>
  );
};
