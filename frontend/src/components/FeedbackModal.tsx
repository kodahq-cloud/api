import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  CreateFeedback,
  ListMyFeedbacks,
  GetFeedbackDetail,
  ReplyFeedback,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { useI18n } from '../utils/i18n';

interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type FeedbackView = 'list' | 'create' | 'detail';
type StatusFilter = 'all' | 'pending' | 'done';
const FEEDBACK_PAGE_LIMIT = 20;

export const FeedbackModal: React.FC<FeedbackModalProps> = ({ isOpen, onClose }) => {
  const { t } = useI18n();
  const [view, setView] = useState<FeedbackView>('list');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [feedbacks, setFeedbacks] = useState<domain.Feedback[]>([]);
  const [selectedFeedback, setSelectedFeedback] = useState<domain.Feedback | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create form state
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');

  // Reply state
  const [replyText, setReplyText] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const fetchFeedbacks = useCallback(async (filter: StatusFilter = statusFilter, targetPage: number = page) => {
    setLoading(true);
    setError(null);
    try {
      const res = await ListMyFeedbacks(filter === 'all' ? '' : filter, targetPage, FEEDBACK_PAGE_LIMIT);
      setFeedbacks((res?.feedbacks || []).filter((f): f is domain.Feedback => f !== null));
      setTotal(res?.total ?? 0);
      setTotalPages(Math.max(1, res?.total_pages ?? 1));
    } catch (err: any) {
      setError(err?.message || String(err) || 'Failed to load feedbacks');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, page]);

  useEffect(() => {
    if (isOpen) {
      setView('list');
      setSelectedFeedback(null);
      setError(null);
      fetchFeedbacks(statusFilter, page);
    }
  }, [isOpen, fetchFeedbacks, statusFilter, page]);

  useEffect(() => {
    if (view === 'detail' && selectedFeedback?.messages?.length) {
      messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
    }
  }, [view, selectedFeedback?.messages?.length]);

  const handleOpenDetail = async (feedbackId: string) => {
    setLoading(true);
    setError(null);
    try {
      const detail = await GetFeedbackDetail(feedbackId);
      if (detail) {
        setSelectedFeedback(detail);
        setView('detail');
      }
    } catch (err: any) {
      setError(err?.message || String(err) || 'Failed to load feedback detail');
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) {
      setError(t('feedback.requiredFields', 'Subject and message are required.'));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await CreateFeedback(subject.trim(), message.trim());
      setSubject('');
      setMessage('');
      if (created) {
        setSelectedFeedback(created);
        setView('detail');
      } else {
        setView('list');
      }
      fetchFeedbacks(statusFilter);
    } catch (err: any) {
      setError(err?.message || String(err) || 'Failed to submit feedback');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFeedback || !replyText.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const updated = await ReplyFeedback(selectedFeedback.id, replyText.trim());
      setReplyText('');
      if (updated) {
        setSelectedFeedback(updated);
      } else {
        await handleOpenDetail(selectedFeedback.id);
      }
      fetchFeedbacks(statusFilter);
    } catch (err: any) {
      setError(err?.message || String(err) || 'Failed to send reply');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const formatDate = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      data-testid="feedback-modal"
    >
      <div className="w-full max-w-2xl h-[620px] max-h-[90vh] bg-surface-container-low border border-outline-variant rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-outline-variant/60 flex items-center justify-between bg-surface-container">
          <div className="flex items-center gap-2.5">
            {view !== 'list' && (
              <button
                type="button"
                onClick={() => {
                  setView('list');
                  setError(null);
                }}
                className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                aria-label="Back to feedback list"
              >
                <span className="material-symbols-outlined text-[20px]">arrow_back</span>
              </button>
            )}
            <span className="material-symbols-outlined text-primary text-[22px]">feedback</span>
            <div>
              <h2 className="font-headline-sm text-sm font-bold text-on-surface">
                {view === 'create'
                  ? t('feedback.newTitle', 'Submit Feedback')
                  : view === 'detail' && selectedFeedback
                  ? selectedFeedback.subject
                  : t('feedback.title', 'Feedback & Support Tickets')}
              </h2>
              <p className="text-[11px] text-on-surface-variant">
                {view === 'create'
                  ? t('feedback.newSubtitle', 'System & app version info is attached automatically')
                  : view === 'detail' && selectedFeedback
                  ? `${selectedFeedback.status.toUpperCase()} • ${formatDate(selectedFeedback.created_at)}`
                  : t('feedback.subtitle', 'Send feedback or track replies from our team')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {view === 'list' && (
              <>
                <button
                  type="button"
                  onClick={() => fetchFeedbacks(statusFilter)}
                  disabled={loading}
                  className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                  title="Refresh"
                >
                  <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>refresh</span>
                </button>
                <button
                  type="button"
                  data-testid="feedback-new-btn"
                  onClick={() => {
                    setError(null);
                    setView('create');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-fixed text-on-primary text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">add</span>
                  <span>{t('feedback.newBtn', 'New Feedback')}</span>
                </button>
              </>
            )}
            {view === 'detail' && selectedFeedback && (
              <button
                type="button"
                onClick={() => handleOpenDetail(selectedFeedback.id)}
                disabled={loading}
                className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                title="Refresh replies"
              >
                <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>refresh</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
              aria-label="Close feedback modal"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
        </div>

        {/* Error Banner */}
        {error && (
          <div className="mx-5 mt-3 p-2.5 bg-error-container/30 border border-error/30 rounded-lg text-error text-xs flex items-center gap-2">
            <span className="material-symbols-outlined text-[16px]">error</span>
            <span>{error}</span>
          </div>
        )}

        {/* Body */}
        {view === 'list' && (
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Filter Tabs */}
            <div className="px-5 pt-3 pb-2 flex items-center gap-2 border-b border-outline-variant/40">
              {(['all', 'pending', 'done'] as StatusFilter[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setStatusFilter(tab);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-medium capitalize transition-colors cursor-pointer ${
                    statusFilter === tab
                      ? 'bg-primary/15 text-primary border border-primary/30'
                      : 'text-on-surface-variant hover:bg-surface-container-high'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {/* Ticket List */}
            <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
              {loading && feedbacks.length === 0 ? (
                <div className="h-full flex items-center justify-center text-on-surface-variant text-xs gap-2">
                  <span className="material-symbols-outlined animate-spin text-[18px]">progress_activity</span>
                  <span>Loading feedbacks...</span>
                </div>
              ) : feedbacks.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-on-surface-variant gap-2 py-8">
                  <span className="material-symbols-outlined text-[36px] opacity-50">inbox</span>
                  <p className="text-sm font-medium text-on-surface">No feedback tickets yet</p>
                  <p className="text-xs max-w-xs">
                    Have a bug report, feature request, or question? Click New Feedback to start a ticket.
                  </p>
                </div>
              ) : (
                feedbacks.map((fb) => (
                  <button
                    key={fb.id}
                    type="button"
                    onClick={() => handleOpenDetail(fb.id)}
                    className="w-full text-left p-3.5 rounded-xl bg-surface-container border border-outline-variant/60 hover:border-primary/50 transition-all cursor-pointer flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-on-surface truncate">{fb.subject}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                            fb.status === 'done'
                              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                              : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                          }`}
                        >
                          {fb.status}
                        </span>
                      </div>
                      {fb.last_message && (
                        <p className="text-xs text-on-surface-variant truncate mt-1">{fb.last_message}</p>
                      )}
                      <div className="flex items-center gap-3 mt-2 text-[10px] text-on-surface-variant/80 font-mono">
                        <span>{formatDate(fb.updated_at || fb.created_at)}</span>
                        <span>•</span>
                        <span>{fb.message_count} messages</span>
                      </div>
                    </div>
                    <span className="material-symbols-outlined text-on-surface-variant text-[18px] mt-1">
                      chevron_right
                    </span>
                  </button>
                ))
              )}
            </div>

            {total > 0 && (
              <div className="px-5 py-2.5 border-t border-outline-variant/40 flex items-center justify-between text-xs text-on-surface-variant">
                <span>
                  Page {page} of {totalPages} · {total} total
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded-lg border border-outline-variant bg-surface-container hover:bg-surface-container-high disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages || loading}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-2.5 py-1 rounded-lg border border-outline-variant bg-surface-container hover:bg-surface-container-high disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {view === 'create' && (
          <form onSubmit={handleCreate} className="flex-1 flex flex-col p-5 gap-4 overflow-y-auto">
            <div className="space-y-1.5">
              <label htmlFor="feedback-subject" className="block text-xs font-medium text-on-surface-variant">
                {t('feedback.subjectLabel', 'Subject')}
              </label>
              <input
                id="feedback-subject"
                type="text"
                required
                maxLength={200}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={t('feedback.subjectPlaceholder', 'Brief summary of your feedback or issue')}
                className="w-full px-3 py-2 bg-surface border border-outline-variant rounded-lg text-sm text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary"
              />
            </div>

            <div className="flex-1 flex flex-col space-y-1.5">
              <label htmlFor="feedback-message" className="block text-xs font-medium text-on-surface-variant">
                {t('feedback.messageLabel', 'Message')}
              </label>
              <textarea
                id="feedback-message"
                required
                maxLength={5000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={t('feedback.messagePlaceholder', 'Describe your feedback, bug steps, or suggestion...')}
                className="flex-1 min-h-[160px] w-full px-3 py-2.5 bg-surface border border-outline-variant rounded-lg text-sm text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary resize-none"
              />
            </div>

            <div className="p-3 rounded-lg bg-surface-container border border-outline-variant/50 text-[11px] text-on-surface-variant flex items-start gap-2">
              <span className="material-symbols-outlined text-[16px] text-primary shrink-0 mt-0.5">info</span>
              <span>
                Your user ID, OS &amp; version (including Linux distro if applicable), basic hardware info, and app
                version will be included automatically to help us investigate faster.
              </span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setView('list')}
                className="px-4 py-2 rounded-lg text-xs font-medium text-on-surface-variant hover:bg-surface-container-high transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-primary hover:bg-primary-fixed text-on-primary text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting ? (
                  <span className="material-symbols-outlined animate-spin text-[16px]">progress_activity</span>
                ) : (
                  <span className="material-symbols-outlined text-[16px]">send</span>
                )}
                <span>{t('feedback.submitBtn', 'Submit Feedback')}</span>
              </button>
            </div>
          </form>
        )}

        {view === 'detail' && selectedFeedback && (
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Metadata bar */}
            <div className="px-5 py-2.5 bg-surface-container/60 border-b border-outline-variant/40 flex flex-wrap items-center gap-2 text-[11px] text-on-surface-variant font-mono">
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase font-sans ${
                  selectedFeedback.status === 'done'
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                }`}
              >
                {selectedFeedback.status}
              </span>
              {selectedFeedback.os && (
                <span className="px-2 py-0.5 rounded bg-surface-container-high">
                  {selectedFeedback.linux_distro || `${selectedFeedback.os} ${selectedFeedback.os_version}`.trim()}
                </span>
              )}
              {selectedFeedback.hardware_info && (
                <span className="px-2 py-0.5 rounded bg-surface-container-high">{selectedFeedback.hardware_info}</span>
              )}
              {selectedFeedback.app_version && (
                <span className="px-2 py-0.5 rounded bg-surface-container-high">v{selectedFeedback.app_version}</span>
              )}
            </div>

            {/* Messages Thread */}
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {(selectedFeedback.messages || []).map((msg) => {
                const isUser = msg.sender_type === 'user';
                return (
                  <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                    <div className="flex items-center gap-1.5 mb-1 text-[10px] text-on-surface-variant">
                      <span className="font-semibold">{isUser ? 'You' : msg.sender_name || 'Admin'}</span>
                      <span>•</span>
                      <span>{formatDate(msg.created_at)}</span>
                    </div>
                    <div
                      className={`max-w-[82%] px-3.5 py-2.5 rounded-2xl text-xs whitespace-pre-wrap leading-relaxed ${
                        isUser
                          ? 'bg-primary/15 text-on-surface border border-primary/30 rounded-tr-xs'
                          : 'bg-surface-container-high text-on-surface border border-outline-variant/60 rounded-tl-xs'
                      }`}
                    >
                      {msg.message}
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* Reply Form */}
            <form
              onSubmit={handleReply}
              className="p-3.5 border-t border-outline-variant/60 bg-surface-container flex items-end gap-2"
            >
              <textarea
                rows={2}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={t('feedback.replyPlaceholder', 'Write a reply...')}
                className="flex-1 px-3 py-2 bg-surface border border-outline-variant rounded-xl text-xs text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary resize-none"
              />
              <button
                type="submit"
                disabled={submitting || !replyText.trim()}
                className="px-3.5 py-2.5 rounded-xl bg-primary hover:bg-primary-fixed text-on-primary text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                {submitting ? (
                  <span className="material-symbols-outlined animate-spin text-[16px]">progress_activity</span>
                ) : (
                  <span className="material-symbols-outlined text-[16px]">send</span>
                )}
                <span>Send</span>
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
