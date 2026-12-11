import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FeedbackModal } from './FeedbackModal';

vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  CreateFeedback: vi.fn(),
  ListMyFeedbacks: vi.fn(),
  GetFeedbackDetail: vi.fn(),
  ReplyFeedback: vi.fn(),
}));

import {
  CreateFeedback as mockCreateFeedback,
  ListMyFeedbacks as mockListMyFeedbacks,
  GetFeedbackDetail as mockGetFeedbackDetail,
  ReplyFeedback as mockReplyFeedback,
} from '../../bindings/github.com/kodahq-cloud/api/app';

describe('FeedbackModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (mockListMyFeedbacks as any).mockResolvedValue({
      feedbacks: [
        {
          id: 'fb-1',
          user_id: 'usr-1',
          subject: 'Login tab order',
          status: 'pending',
          os: 'linux',
          os_version: '24.04',
          linux_distro: 'Ubuntu 24.04',
          hardware_info: 'amd64 / 8 CPU cores',
          app_version: '0.1.0',
          last_message: 'Tab goes to forgot button',
          message_count: 1,
          created_at: '2026-12-11T00:00:00Z',
          updated_at: '2026-12-11T00:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      limit: 50,
      total_pages: 1,
    });
  });

  it('loads and displays feedback list when opened', async () => {
    render(<FeedbackModal isOpen={true} onClose={vi.fn()} />);

    expect(await screen.findByText('Login tab order')).toBeInTheDocument();
    expect(screen.getAllByText('pending').length).toBeGreaterThanOrEqual(2);
  });

  it('submits a new feedback and opens ticket detail', async () => {
    (mockCreateFeedback as any).mockResolvedValue({
      id: 'fb-2',
      user_id: 'usr-1',
      subject: 'Crash on export',
      status: 'pending',
      os: 'linux',
      linux_distro: 'Ubuntu 24.04',
      hardware_info: 'amd64 / 8 CPU cores',
      app_version: '0.1.0',
      created_at: '2026-12-11T01:00:00Z',
      messages: [
        {
          id: 'msg-1',
          feedback_id: 'fb-2',
          sender_type: 'user',
          sender_id: 'usr-1',
          sender_name: 'Tester',
          message: 'Export fails on large collection',
          created_at: '2026-12-11T01:00:00Z',
        },
      ],
    });

    render(<FeedbackModal isOpen={true} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByTestId('feedback-new-btn'));

    fireEvent.change(screen.getByLabelText(/subject/i), { target: { value: 'Crash on export' } });
    fireEvent.change(screen.getByLabelText(/message/i), { target: { value: 'Export fails on large collection' } });
    fireEvent.click(screen.getByRole('button', { name: /submit feedback/i }));

    await waitFor(() => {
      expect(mockCreateFeedback).toHaveBeenCalledWith('Crash on export', 'Export fails on large collection');
      expect(screen.getByText('Export fails on large collection')).toBeInTheDocument();
    });
  });

  it('opens detail and sends a reply', async () => {
    (mockGetFeedbackDetail as any).mockResolvedValue({
      id: 'fb-1',
      user_id: 'usr-1',
      subject: 'Login tab order',
      status: 'pending',
      os: 'linux',
      linux_distro: 'Ubuntu 24.04',
      hardware_info: 'amd64 / 8 CPU cores',
      app_version: '0.1.0',
      created_at: '2026-12-11T00:00:00Z',
      messages: [
        {
          id: 'msg-1',
          feedback_id: 'fb-1',
          sender_type: 'user',
          sender_id: 'usr-1',
          sender_name: 'Tester',
          message: 'Tab goes to forgot button',
          created_at: '2026-12-11T00:00:00Z',
        },
        {
          id: 'msg-2',
          feedback_id: 'fb-1',
          sender_type: 'admin',
          sender_id: 'adm-1',
          sender_name: 'Support',
          message: 'Can you share your app version?',
          created_at: '2026-12-11T00:05:00Z',
        },
      ],
    });
    (mockReplyFeedback as any).mockResolvedValue({
      id: 'fb-1',
      user_id: 'usr-1',
      subject: 'Login tab order',
      status: 'pending',
      messages: [
        {
          id: 'msg-1',
          feedback_id: 'fb-1',
          sender_type: 'user',
          sender_id: 'usr-1',
          sender_name: 'Tester',
          message: 'Tab goes to forgot button',
          created_at: '2026-12-11T00:00:00Z',
        },
        {
          id: 'msg-2',
          feedback_id: 'fb-1',
          sender_type: 'admin',
          sender_id: 'adm-1',
          sender_name: 'Support',
          message: 'Can you share your app version?',
          created_at: '2026-12-11T00:05:00Z',
        },
        {
          id: 'msg-3',
          feedback_id: 'fb-1',
          sender_type: 'user',
          sender_id: 'usr-1',
          sender_name: 'Tester',
          message: 'Using v0.1.0',
          created_at: '2026-12-11T00:06:00Z',
        },
      ],
    });

    render(<FeedbackModal isOpen={true} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByText('Login tab order'));

    expect(await screen.findByText('Can you share your app version?')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/write a reply/i), { target: { value: 'Using v0.1.0' } });
    fireEvent.click(screen.getByRole('button', { name: /send/i }));

    await waitFor(() => {
      expect(mockReplyFeedback).toHaveBeenCalledWith('fb-1', 'Using v0.1.0');
      expect(screen.getByText('Using v0.1.0')).toBeInTheDocument();
    });
  });
});
