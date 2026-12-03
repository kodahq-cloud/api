import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import {
  FolderPickerModal,
  getFolderBreadcrumbs,
  getFolderPathString,
} from './FolderPickerModal';
import { ApiFolder } from '../../types/request';

const mockFolders: ApiFolder[] = [
  { id: 'f-1', name: 'Folder A', project_id: 'p-1', sort: 0 },
  { id: 'f-2', name: 'Folder B', project_id: 'p-1', parentId: 'f-1', sort: 0 },
  { id: 'f-3', name: 'Folder C', project_id: 'p-1', parentId: 'f-2', sort: 0 },
  { id: 'f-4', name: 'Folder X', project_id: 'p-1', sort: 1 },
];

describe('FolderPickerModal and Breadcrumbs', () => {
  it('correctly builds breadcrumbs and path string', () => {
    const breadcrumbs = getFolderBreadcrumbs('f-3', mockFolders);
    expect(breadcrumbs.map((f) => f.name)).toEqual(['Folder A', 'Folder B', 'Folder C']);

    const path = getFolderPathString('f-3', mockFolders);
    expect(path).toBe('Folder A > Folder B > Folder C');
  });

  it('handles root folder breadcrumb', () => {
    const path = getFolderPathString('f-1', mockFolders);
    expect(path).toBe('Folder A');
  });

  it('handles undefined or missing folder', () => {
    expect(getFolderPathString(undefined, mockFolders)).toBe('');
    expect(getFolderPathString('nonexistent', mockFolders)).toBe('');
  });

  it('renders modal with hierarchical tree when open', () => {
    const handleSelect = vi.fn();
    const handleClose = vi.fn();

    render(
      <FolderPickerModal
        isOpen={true}
        folders={mockFolders}
        selectedFolderId="f-3"
        onSelect={handleSelect}
        onClose={handleClose}
      />
    );

    expect(screen.getByText('Select Target Folder')).toBeInTheDocument();
    expect(screen.getByText('Folder A')).toBeInTheDocument();
    expect(screen.getByText('Folder B')).toBeInTheDocument();
    expect(screen.getByText('Folder C')).toBeInTheDocument();
    expect(screen.getByText('Folder X')).toBeInTheDocument();

    // Selected breadcrumb bar displays Folder A > Folder B > Folder C
    expect(screen.getByText('Folder A > Folder B > Folder C')).toBeInTheDocument();
  });

  it('allows searching and selecting a folder', () => {
    const handleSelect = vi.fn();
    const handleClose = vi.fn();

    render(
      <FolderPickerModal
        isOpen={true}
        folders={mockFolders}
        selectedFolderId="f-1"
        onSelect={handleSelect}
        onClose={handleClose}
      />
    );

    // Search for Folder C
    const searchInput = screen.getByPlaceholderText('Search folders...');
    fireEvent.change(searchInput, { target: { value: 'Folder C' } });

    // Click on search result
    const folderCEl = screen.getByText('Folder C');
    fireEvent.click(folderCEl);

    // Confirm button
    const confirmBtn = screen.getByRole('button', { name: /Select This Folder/i });
    fireEvent.click(confirmBtn);

    expect(handleSelect).toHaveBeenCalledWith('f-3');
    expect(handleClose).toHaveBeenCalled();
  });
});
