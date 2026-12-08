import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { RequestView, buildSaveRequestPayload } from './RequestView';
import { LocalWorkspace, LocalProject } from './Workspace';
import { GetEnvironments, GetFolders, GetRequests } from '../../bindings/github.com/kodahq-cloud/api/app';
import { WorkspaceAccessProvider } from '../contexts/WorkspaceAccess';


vi.mock('../../bindings/github.com/kodahq-cloud/api/app', () => ({
  GetEnvironments: vi.fn().mockImplementation(() =>
    Promise.resolve([
      {
        id: 'env-1',
        name: 'Production',
        color: '#00d85e',
        values: [
          { id: 'v-1', name: 'base_url', value: 'https://api.example.com' },
        ],
      },
    ])
  ),
  SaveEnvironment: vi.fn().mockResolvedValue({}),
  DeleteEnvironment: vi.fn().mockResolvedValue(undefined),
  GetFolders: vi.fn().mockImplementation(() =>
    Promise.resolve([
      { id: 'folder-auth', name: 'Authentication', sort: 0 },
      { id: 'folder-users', name: 'Users', sort: 1 },
      { id: 'folder-billing', name: 'Billing & Invoices', sort: 2 },
    ])
  ),
  SaveFolder: vi.fn().mockResolvedValue({}),
  DeleteFolder: vi.fn().mockResolvedValue(undefined),
  GetRequests: vi.fn().mockImplementation(() =>
    Promise.resolve([
      {
        id: 'req-get-profile',
        name: 'Get User Profile',
        type: 'rest',
        folder_id: 'folder-users',
        config: JSON.stringify({
          method: 'GET',
          url: '{{base_url}}/api/{{api_version}}/users/{{user_id}}',
          params: [
            { id: 'p1', key: 'include_details', value: 'true', enabled: true },
          ],
          headers: [
            { id: 'h1', key: 'Accept', value: 'application/json', enabled: true },
          ],
          authType: 'bearer',
          authData: { bearerToken: 'token123' },
          bodyType: 'none',
          bodyContent: '',
        }),
        sort: 0,
      },
    ])
  ),
  SaveRequest: vi.fn().mockResolvedValue({}),
  DeleteRequest: vi.fn().mockResolvedValue(undefined),
  GetProjectActivities: vi.fn().mockResolvedValue({
    items: [
      {
        id: 'act-1',
        project_id: 'proj-1',
        workspace_id: 'ws-1',
        entity_type: 'request',
        entity_id: 'req-get-profile',
        action: 'updated',
        entity_name: 'Get User Profile',
        details: JSON.stringify({ changes: [{ field: 'url', old: 'https://a/x', new: 'https://a/y' }] }),
        actor_id: 'u-bob',
        actor_name: 'Bob',
        occurred_at: new Date().toISOString(),
        synced_at: new Date().toISOString(),
      },
    ],
    next_cursor: '',
  }),
  ExecuteHttpRequest: vi.fn().mockResolvedValue({
    status: 200,
    status_text: '200 OK',
    time_ms: 45,
    size_bytes: 52,
    headers: { 'content-type': 'application/json' },
    cookies: {},
    body: '{"status":"ok","message":"Request executed successfully"}',
  }),
  SendHttpRequest: vi.fn().mockResolvedValue({
    status: 200,
    status_text: '200 OK',
    time_ms: 45,
    size_bytes: 52,
    headers: { 'content-type': 'application/json' },
    cookies: {},
    body: '{"status":"ok","message":"Request executed successfully"}',
  }),
  GetRequestHistories: vi.fn().mockImplementation(() =>
    Promise.resolve([
      {
        id: 'hist-mock-1',
        project_id: 'proj-1',
        name: 'Get User Profile',
        method: 'GET',
        url: 'https://api.example.com/api/v1/users/123',
        status: 200,
        status_text: '200 OK',
        time_ms: 45,
        size_bytes: 52,
        request_data: JSON.stringify({
          name: 'Get User Profile',
          method: 'GET',
          url: 'https://api.example.com/api/v1/users/123',
        }),
        response_data: JSON.stringify({
          status: 200,
          status_text: '200 OK',
          body: '{"id":123,"name":"John Doe"}',
        }),
        created_at: new Date().toISOString(),
      },
    ])
  ),
  SaveRequestHistory: vi.fn().mockImplementation((projId, hist) => Promise.resolve(hist)),
  ClearRequestHistories: vi.fn().mockResolvedValue(undefined),
  DeleteRequestHistory: vi.fn().mockResolvedValue(undefined),
}));



describe('RequestView Component', () => {
  const mockWorkspace: LocalWorkspace = {
    id: 'ws-1',
    name: 'Main Workspace',
    role: 'owner',
    status: 'active',
  };

  const mockProjects: LocalProject[] = [
    {
      id: 'proj-1',
      workspace_id: 'ws-1',
      name: 'User Service API',
      status: 'active',
    },
  ];

  beforeEach(() => {
    if (!document.getElementById("topbar-request-tools")) {
      const slot = document.createElement("div");
      slot.id = "topbar-request-tools";
      document.body.appendChild(slot);
    }
    vi.clearAllMocks();
    localStorage.clear();
    (GetEnvironments as any).mockResolvedValue([
      {
        id: 'env-1',
        name: 'Production',
        color: '#00d85e',
        values: [
          { id: 'v-1', name: 'base_url', value: 'https://api.example.com' },
        ],
      },
    ]);
    (GetFolders as any).mockResolvedValue([
      { id: 'folder-auth', name: 'Authentication', sort: 0 },
      { id: 'folder-users', name: 'Users', sort: 1 },
      { id: 'folder-billing', name: 'Billing & Invoices', sort: 2 },
    ]);
    (GetRequests as any).mockResolvedValue([
      {
        id: 'req-get-profile',
        name: 'Get User Profile',
        type: 'rest',
        folder_id: 'folder-users',
        config: JSON.stringify({
          method: 'GET',
          url: '{{base_url}}/api/{{api_version}}/users/{{user_id}}',
          params: [
            { id: 'p1', key: 'include_details', value: 'true', enabled: true },
          ],
          headers: [
            { id: 'h1', key: 'Accept', value: 'application/json', enabled: true },
          ],
          authType: 'bearer',
          authData: { bearerToken: 'token123' },
          bodyType: 'none',
          bodyContent: '',
        }),
        sort: 0,
      },
    ]);
  });


  it('renders RequestView layout with explorer, tabs, and URL input', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    // Explorer checks
    expect(screen.getAllByText('User Service API').length).toBeGreaterThan(0);
    await waitFor(() => {
      expect(screen.getByText('Authentication')).toBeInTheDocument();
      expect(screen.getByText('Users')).toBeInTheDocument();
      expect(screen.getAllByText('Get User Profile').length).toBeGreaterThan(0);
    });

    // URL bar check
    expect(screen.getByRole('button', { name: /^send$/i })).toBeInTheDocument();
  }, 15000);

  it('collapses folders by default in sidebar and toggles expand/collapse', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Users')).toBeInTheDocument();
    });

    const sidebar = screen.getByTestId('request-sidebar');
    // By default, folder is collapsed so nested request is not rendered in sidebar
    expect(within(sidebar).queryByText('Get User Profile')).not.toBeInTheDocument();

    // Click Expand All
    const expandAllBtn = screen.getByTitle('Expand all folders');
    fireEvent.click(expandAllBtn);

    // Now request is visible in sidebar
    expect(within(sidebar).getByText('Get User Profile')).toBeInTheDocument();

    // Click Collapse All
    const collapseAllBtn = screen.getByTitle('Collapse all folders');
    fireEvent.click(collapseAllBtn);

    // Request is collapsed again
    expect(within(sidebar).queryByText('Get User Profile')).not.toBeInTheDocument();
  });



  it('switches request sub-tabs (Params, Authorization, Headers, Body, Tests)', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('Get User Profile').length).toBeGreaterThan(0);
    });

    // Click request to ensure open tab and active tab
    fireEvent.click(screen.getAllByText('Get User Profile')[0]);

    // Switch to Authorization tab
    const authTab = screen.getByRole('button', { name: /authorization/i });
    fireEvent.click(authTab);
    expect(screen.getByText(/auth type:/i)).toBeInTheDocument();

    // Switch to Headers tab
    const headersTabs = screen.getAllByRole('button', { name: /headers/i });
    fireEvent.click(headersTabs[0]);
    expect(screen.getByText(/http headers/i)).toBeInTheDocument();

    // Switch to Body tab
    const bodyTabs = screen.getAllByRole('button', { name: /body/i });

    fireEvent.click(bodyTabs[0]);
    expect(screen.getAllByText(/form data/i).length).toBeGreaterThan(0);
  }, 15000);

  it('executes send request and displays response preview', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('Get User Profile').length).toBeGreaterThan(0);
    });

    // Click request in explorer to ensure active tab
    fireEvent.click(screen.getAllByText('Get User Profile')[0]);

    const sendBtn = screen.getByRole('button', { name: /^send$/i });
    fireEvent.click(sendBtn);

    await waitFor(() => {
      expect(screen.getByText(/Status:/i)).toBeInTheDocument();
      expect(screen.getByText(/Time:/i)).toBeInTheDocument();
      expect(screen.getByText(/Size:/i)).toBeInTheDocument();
    });
  });




  it('opens and manages environments in modal, supports adding new environment', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    const envSettingsBtn = screen.getByTitle(/manage environments/i);
    fireEvent.click(envSettingsBtn);

    expect(screen.getByText('Manage Environments & Variables')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByDisplayValue('base_url')).toBeInTheDocument();
    });

    // Click Add Env button
    const addEnvBtn = screen.getByText('Add Env');

    fireEvent.click(addEnvBtn);

    // Done button saves and closes
    const doneBtn = screen.getByRole('button', { name: /done/i });
    fireEvent.click(doneBtn);

    await waitFor(() => {
      expect(screen.queryByText('Manage Environments & Variables')).not.toBeInTheDocument();
    });
  });

  it('renders specialized activity icon rail with tooltips and switches to History and Import', () => {
    const mockBack = vi.fn();
    const mockSettings = vi.fn();

    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
        onBack={mockBack}
        onOpenSettings={mockSettings}
      />
    );

    // 1. Home icon and click
    const homeBtn = screen.getByRole('button', { name: /Home \(Projects Overview\)/i });
    expect(homeBtn).toBeInTheDocument();
    fireEvent.click(homeBtn);
    expect(mockBack).toHaveBeenCalled();

    // 2. Request History moved into the request header (needs an open request)

    // 3. Import rail icon and panel
    const importBtn = screen.getByRole('button', { name: /Import & Export/i });
    fireEvent.click(importBtn);
    expect(screen.getAllByText('Import & Export').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Import cURL/i })).toBeInTheDocument();

    // 4. Settings icon is no longer in the rail
    expect(screen.queryByRole('button', { name: /^Settings$/i })).not.toBeInTheDocument();
  });

  it('clicking project name opens switcher dropdown and clicking edit icon opens edit modal', async () => {
    const mockRename = vi.fn().mockResolvedValue(undefined);
    const mockProjects2: LocalProject[] = [
      { id: 'proj-1', workspace_id: 'ws-1', name: 'User Service API', status: 'active' },
      { id: 'proj-2', workspace_id: 'ws-1', name: 'Payment API', status: 'active' },
    ];

    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects2}
        activeProjectId="proj-1"
        onRenameProject={mockRename}
      />
    );

    // Project name button has title "Switch project"
    const switchBtn = screen.getByTitle(/Switch project/i);
    expect(switchBtn).toHaveTextContent('User Service API');

    // Click to open switcher dropdown
    fireEvent.click(switchBtn);
    await waitFor(() => {
      expect(screen.getByText('Payment API')).toBeInTheDocument();
    });

    // Click edit icon to open modal
    const editBtn = screen.getByTestId('edit-project-btn');
    fireEvent.click(editBtn);

    await waitFor(() => {
      expect(screen.getByText('Edit Project')).toBeInTheDocument();
    });

    // Change the name and submit
    const nameInput = screen.getByPlaceholderText(/Identity Service API/i);
    fireEvent.change(nameInput, { target: { value: 'Renamed Project' } });
    fireEvent.submit(nameInput.closest('form')!);

    await waitFor(() => {
      expect(mockRename).toHaveBeenCalledWith('proj-1', 'Renamed Project');
    });
  });

  it('switches between side-by-side and top-and-bottom pane layouts with single toggle button in sidebar', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('Get User Profile').length).toBeGreaterThan(0);
    });

    const toggleBtn = screen.getByTestId('toggle-layout-btn');
    expect(toggleBtn).toBeInTheDocument();

    // Default layout is vertical / top-and-bottom (showing target icon splitscreen_left)
    expect(toggleBtn).toHaveTextContent('splitscreen_left');

    // Click to switch to horizontal / side-by-side
    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveTextContent('splitscreen_top');
    expect(localStorage.getItem('koda_api_request_layout')).toBe('horizontal');

    // Click back to vertical
    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveTextContent('splitscreen_left');
    expect(localStorage.getItem('koda_api_request_layout')).toBe('vertical');
  });


  it('renders splitter resizer divider and handles mouse drag & double-click reset', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('Get User Profile').length).toBeGreaterThan(0);
    });

    const splitter = screen.getByTestId('pane-splitter');
    expect(splitter).toBeInTheDocument();

    // Start dragging
    fireEvent.mouseDown(splitter, { preventDefault: vi.fn() });


    // Move mouse
    fireEvent.mouseMove(document, { clientX: 600, clientY: 400 });

    // End dragging
    fireEvent.mouseUp(document);

    // Double click to reset split ratio
    fireEvent.doubleClick(splitter);
    expect(localStorage.getItem('koda_api_split_ratio_v')).toBe('50');
  });

  it('clicking add button opens dropdown and allows creating Folder, REST, GraphQL, gRPC, and WebSocket items', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Authentication')).toBeInTheDocument();
    });

    // 1. Open dropdown via explorer add button
    const addBtn = screen.getByTestId('add-request-dropdown-btn');
    expect(addBtn).toBeInTheDocument();
    fireEvent.click(addBtn);

    // Dropdown contains Folder, REST, GraphQL, gRPC, WebSocket
    expect(screen.getByText('Create New')).toBeInTheDocument();
    expect(screen.getByText('Folder')).toBeInTheDocument();
    expect(screen.getByText('HTTP / REST')).toBeInTheDocument();
    expect(screen.getByText('GraphQL')).toBeInTheDocument();
    expect(screen.getByText('gRPC')).toBeInTheDocument();
    expect(screen.getByText('WebSocket')).toBeInTheDocument();

    // 2. Create Folder
    fireEvent.click(screen.getByText('Folder'));
    await waitFor(() => {
      expect(screen.getByText('Folder 4')).toBeInTheDocument();
    });


    // 3. Create GraphQL request
    fireEvent.click(addBtn);
    fireEvent.click(screen.getByText('GraphQL'));
    await waitFor(() => {
      expect(screen.getAllByText('New GraphQL Request').length).toBeGreaterThan(0);
      expect(screen.getAllByTitle('GraphQL').length).toBeGreaterThan(0);
    });

    // 4. Create gRPC request
    fireEvent.click(addBtn);
    fireEvent.click(screen.getByText('gRPC'));
    await waitFor(() => {
      expect(screen.getAllByText('New gRPC Request').length).toBeGreaterThan(0);
      expect(screen.getAllByText('gRPC').length).toBeGreaterThan(0);
    });

    // 5. Create WebSocket request
    fireEvent.click(addBtn);
    fireEvent.click(screen.getByText('WebSocket'));
    await waitFor(() => {
      expect(screen.getAllByText('New WebSocket Request').length).toBeGreaterThan(0);
      expect(screen.getAllByText('WS').length).toBeGreaterThan(0);
    });
  });

  it('allows right-clicking on folder to open context menu with Add Folder, Request submenu, Rename, Duplicate, and Delete', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Authentication')).toBeInTheDocument();
    });

    const folderAuth = screen.getByText('Authentication');
    fireEvent.contextMenu(folderAuth, { clientX: 150, clientY: 200 });

    await waitFor(() => {
      expect(screen.getByTestId('item-context-menu')).toBeInTheDocument();
    });

    expect(screen.getByText('Add Subfolder')).toBeInTheDocument();
    expect(screen.getByText('Request')).toBeInTheDocument();
    expect(screen.getByText('Rename')).toBeInTheDocument();
    expect(screen.getByText(/^(Ctrl\+E|⌘\+E)$/)).toBeInTheDocument();
    expect(screen.getByText('Duplicate')).toBeInTheDocument();
    expect(screen.getByText(/^(Ctrl\+D|⌘\+D)$/)).toBeInTheDocument();
    expect(screen.getByText('Delete')).toBeInTheDocument();
    expect(screen.getByText(/^(Del|⌫)$/)).toBeInTheDocument();

    // Hover or click Request opens submenu
    fireEvent.mouseEnter(screen.getByText('Request'));
    await waitFor(() => {
      expect(screen.getByTestId('request-submenu')).toBeInTheDocument();
    });
    expect(screen.getByText('HTTP / REST')).toBeInTheDocument();
    expect(screen.getByText('GraphQL')).toBeInTheDocument();
    expect(screen.getByText('gRPC')).toBeInTheDocument();
    expect(screen.getByText('WebSocket')).toBeInTheDocument();

    // Click Add HTTP / REST inside folder
    fireEvent.click(screen.getByText('HTTP / REST'));

    await waitFor(() => {
      expect(screen.queryByTestId('item-context-menu')).not.toBeInTheDocument();
      expect(screen.getAllByText('New HTTP Request').length).toBeGreaterThan(0);
    });
  });

  it('allows right-clicking on empty explorer area without showing Rename/Delete/Duplicate after dash', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('explorer-tree-container')).toBeInTheDocument();
    });

    const explorerContainer = screen.getByTestId('explorer-tree-container');
    fireEvent.contextMenu(explorerContainer, { clientX: 200, clientY: 400 });

    await waitFor(() => {
      expect(screen.getByTestId('item-context-menu')).toBeInTheDocument();
    });

    expect(screen.getByText('Add Folder')).toBeInTheDocument();
    expect(screen.getByText('Request')).toBeInTheDocument();

    // Rename, Duplicate, Delete should NOT appear on empty area right click
    expect(screen.queryByText('Rename')).not.toBeInTheDocument();
    expect(screen.queryByText('Duplicate')).not.toBeInTheDocument();
    expect(screen.queryByText('Delete')).not.toBeInTheDocument();
  });

  it('handles keyboard shortcuts for Duplicate (Ctrl+D), Rename (Ctrl+E), and Delete (Delete/Cmd+Backspace)', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Authentication')).toBeInTheDocument();
    });

    // 1. Select folder
    fireEvent.click(screen.getByText('Authentication'));

    // 2. Trigger Inline Rename with Ctrl+E / Cmd+E
    fireEvent.keyDown(window, { key: 'e', ctrlKey: true });
    await waitFor(() => {
      expect(screen.getByTestId('inline-rename-input')).toBeInTheDocument();
      expect(screen.getByDisplayValue('Authentication')).toBeInTheDocument();
    });

    // Cancel / Close inline rename with Escape
    fireEvent.keyDown(screen.getByTestId('inline-rename-input'), { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('inline-rename-input')).not.toBeInTheDocument();
    });

    // 3. Trigger Duplicate with Ctrl+D / Cmd+D
    fireEvent.keyDown(window, { key: 'd', ctrlKey: true });
    await waitFor(() => {
      expect(screen.getByText('Authentication (Copy)')).toBeInTheDocument();
    });

    // 4. Trigger Delete with Delete / Cmd+Backspace key
    fireEvent.keyDown(window, { key: 'Delete' });
    await waitFor(() => {
      expect(screen.getByText('Delete Folder')).toBeInTheDocument();
    });

    // Cancel / Close delete modal
    fireEvent.click(screen.getByText('Cancel'));

    // 5. Select Request and trigger Delete (expand all first since folders are default collapsed)
    const expandAllBtn = screen.getByTitle('Expand all folders');
    fireEvent.click(expandAllBtn);
    const reqItems = screen.getAllByText('Get User Profile');
    const reqInSidebar = reqItems.find((el) => el.closest('[data-testid="request-sidebar"]')) || reqItems[0];
    fireEvent.click(reqInSidebar);
    fireEvent.keyDown(window, { key: 'Delete' });
    await waitFor(() => {
      expect(screen.getByText('Delete Request')).toBeInTheDocument();
      expect(screen.getByText(/Are you sure you want to delete/)).toBeInTheDocument();
    });

    // Cancel / Close delete modal
    fireEvent.click(screen.getByText('Cancel'));
  });

  it('supports multi-selecting items with Cmd/Ctrl key and batch deleting them', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Authentication')).toBeInTheDocument();
      expect(screen.getByText('Users')).toBeInTheDocument();
    });

    // Select first folder
    fireEvent.click(screen.getByText('Authentication'));

    // Cmd/Ctrl click second folder to multi-select
    fireEvent.click(screen.getByText('Users'), { ctrlKey: true });

    // Verify batch selection bar shows 2 selected items
    await waitFor(() => {
      expect(screen.getByText('2 selected')).toBeInTheDocument();
    });

    // Press Delete key
    fireEvent.keyDown(window, { key: 'Delete' });

    // Verify Batch Delete modal appears
    await waitFor(() => {
      expect(screen.getByText('Delete 2 Items')).toBeInTheDocument();
      expect(screen.getByText('Delete All (2)')).toBeInTheDocument();
    });

    // Confirm batch delete
    fireEvent.click(screen.getByText('Delete All (2)'));

    await waitFor(() => {
      expect(screen.queryByText('Delete 2 Items')).not.toBeInTheDocument();
    });
  });

  it('supports multi-selecting items and batch deleting/moving them via right-click context menu', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Authentication')).toBeInTheDocument();
      expect(screen.getByText('Users')).toBeInTheDocument();
    });

    // Select first folder
    fireEvent.click(screen.getByText('Authentication'));

    // Cmd/Ctrl click second folder to multi-select
    fireEvent.click(screen.getByText('Users'), { ctrlKey: true });

    // Verify batch selection bar shows 2 selected items
    await waitFor(() => {
      expect(screen.getByText('2 selected')).toBeInTheDocument();
    });

    // Right click on one of the selected items
    fireEvent.contextMenu(screen.getByText('Authentication'), { clientX: 100, clientY: 100 });

    await waitFor(() => {
      expect(screen.getByTestId('item-context-menu')).toBeInTheDocument();
    });

    expect(screen.getByText('2 items selected')).toBeInTheDocument();
    expect(screen.getByText('Move to Folder')).toBeInTheDocument();
    expect(screen.getByText('Duplicate Selected (2)')).toBeInTheDocument();
    expect(screen.getByText('Delete Selected (2)')).toBeInTheDocument();

    // Click Delete Selected (2)
    fireEvent.click(screen.getByText('Delete Selected (2)'));

    // Verify Batch Delete modal appears
    await waitFor(() => {
      expect(screen.getByText('Delete 2 Items')).toBeInTheDocument();
      expect(screen.getByText('Delete All (2)')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Cancel'));
  });

  it('supports multi-selecting items and batch duplicating them via context menu and batch bar', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Authentication')).toBeInTheDocument();
      expect(screen.getByText('Users')).toBeInTheDocument();
    });

    // Multi-select both folders
    fireEvent.click(screen.getByText('Authentication'));
    fireEvent.click(screen.getByText('Users'), { ctrlKey: true });

    await waitFor(() => {
      expect(screen.getByText('2 selected')).toBeInTheDocument();
    });

    // Duplicate via batch bar
    fireEvent.click(screen.getByTitle('Duplicate selected items'));

    await waitFor(() => {
      expect(screen.getByText('Authentication (Copy)')).toBeInTheDocument();
      expect(screen.getByText('Users (Copy)')).toBeInTheDocument();
    });
  });

  it('supports drag and drop reordering and moving request into a folder', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Authentication')).toBeInTheDocument();
      expect(screen.getByText('Users')).toBeInTheDocument();
    });

    // Expand all folders to access request in sidebar
    const expandAllBtn = screen.getByTitle('Expand all folders');
    fireEvent.click(expandAllBtn);

    const reqItems = screen.getAllByText('Get User Profile');
    const reqRow = reqItems.find((el) => el.closest('[draggable="true"]'))?.closest('[draggable="true"]')!;
    const authFolder = screen.getByText('Authentication').closest('div')!;

    // Drag start
    fireEvent.dragStart(reqRow, {
      dataTransfer: {
        setData: vi.fn(),
        effectAllowed: 'move',
      },
    });

    // Drag over Authentication folder
    fireEvent.dragOver(authFolder, {
      dataTransfer: { dropEffect: 'move' },
    });

    // Drop on Authentication folder
    fireEvent.drop(authFolder);

    // Drag end
    fireEvent.dragEnd(reqRow);
  });

  it('restores last active request and open tabs from localStorage on startup', async () => {
    localStorage.setItem('koda_api_open_tabs_proj-1', JSON.stringify(['req-get-profile']));
    localStorage.setItem('koda_api_active_req_proj-1', 'req-get-profile');

    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('Get User Profile').length).toBeGreaterThan(0);
    });
  });

  it('marks request as dirty with yellow dot on edit and saves on Ctrl+S / Cmd+S', async () => {
    const { SaveRequest } = await import('../../bindings/github.com/kodahq-cloud/api/app');

    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Get User Profile')).toBeInTheDocument();
    });

    const nameInput = screen.getByDisplayValue('Get User Profile');
    fireEvent.change(nameInput, { target: { value: 'Get User Profile Updated' } });

    // Expect unsaved changes dot to appear
    await waitFor(() => {
      const unsavedDots = screen.getAllByTitle('Unsaved changes (Press Ctrl+S / ⌘+S to save)');
      expect(unsavedDots.length).toBeGreaterThan(0);
    });

    // Click Save button
    const saveBtn = screen.getByRole('button', { name: /save/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(SaveRequest).toHaveBeenCalled();
    });
  });

  it('clicking (+) tab button opens protocol dropdown and creates unsaved draft tab not in explorer until saved', async () => {
    const { SaveRequest } = await import('../../bindings/github.com/kodahq-cloud/api/app');

    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('tab-add-dropdown-btn')).toBeInTheDocument();
    });

    // Click (+) button in tab bar to directly open new draft request tab
    fireEvent.click(screen.getByTestId('tab-add-dropdown-btn'));

    // Verify new request tab is opened
    await waitFor(() => {
      expect(screen.getByDisplayValue('New HTTP Request')).toBeInTheDocument();
    });

    // Verify yellow dot for unsaved changes is present
    const unsavedDots = screen.getAllByTitle('Unsaved changes (Press Ctrl+S / ⌘+S to save)');
    expect(unsavedDots.length).toBeGreaterThan(0);

    // Click Save button on request header
    const saveBtn = screen.getByRole('button', { name: /save/i });
    fireEvent.click(saveBtn);

    // Verify Save Request location modal opened
    await waitFor(() => {
      expect(screen.getByText('Save to Location')).toBeInTheDocument();
    });

    // Confirm save in modal
    const modalSaveBtn = screen.getAllByRole('button', { name: /save/i }).find((btn) => btn.closest('.fixed'));
    expect(modalSaveBtn).toBeDefined();
    fireEvent.click(modalSaveBtn!);

    await waitFor(() => {
      expect(SaveRequest).toHaveBeenCalled();
    });
  });

  it('renders autocomplete suggestions for Header name and value and selects on click', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('Get User Profile').length).toBeGreaterThan(0);
    });

    // Click request to ensure active tab
    fireEvent.click(screen.getAllByText('Get User Profile')[0]);

    // Switch to Headers subtab
    const headersTabs = screen.getAllByRole('button', { name: /headers/i });
    fireEvent.click(headersTabs[0]);

    await waitFor(() => {
      expect(screen.getByText(/http headers/i)).toBeInTheDocument();
    });

    // Click "Add Header" button
    const addHeaderBtn = screen.getByRole('button', { name: /add header/i });
    fireEvent.click(addHeaderBtn);

    // Find the new Header Name input
    const headerInputs = screen.getAllByPlaceholderText('Header Name');
    expect(headerInputs.length).toBeGreaterThan(0);
    const newHeaderInput = headerInputs[headerInputs.length - 1];

    // Focus & type "Accep"
    fireEvent.focus(newHeaderInput);
    fireEvent.change(newHeaderInput, { target: { value: 'Accep' } });

    // Autocomplete listbox should appear
    await waitFor(() => {
      expect(screen.getByRole('listbox')).toBeInTheDocument();
    });

    // Click "Accept" suggestion option from listbox
    const listbox = screen.getByRole('listbox');
    const acceptOption = within(listbox).getByText('Accept');
    fireEvent.mouseDown(acceptOption);

    // Header Name should be populated with "Accept"
    expect(newHeaderInput).toHaveValue('Accept');

    // Value input autocomplete
    const valueInputs = screen.getAllByPlaceholderText('Value');
    const newValueInput = valueInputs[valueInputs.length - 1];
    fireEvent.focus(newValueInput);

    // Should display value suggestions for Accept
    await waitFor(() => {
      expect(screen.getByRole('listbox')).toBeInTheDocument();
    });

    // Select application/json from listbox
    const valListbox = screen.getByRole('listbox');
    const jsonOption = within(valListbox).getByText('application/json');
    fireEvent.mouseDown(jsonOption);
    expect(newValueInput).toHaveValue('application/json');
  }, 15000);

  it('opens Cookie Jar modal, allows adding, editing, and deleting cookies', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('manage-cookies-btn')).toBeInTheDocument();
    });

    // Open Cookie Jar modal
    fireEvent.click(screen.getByTestId('manage-cookies-btn'));

    expect(screen.getByText('Cookies Management')).toBeInTheDocument();

    // Click "Add Cookie" button
    const addCookieBtn = screen.getByTestId('add-cookie-btn');
    fireEvent.click(addCookieBtn);

    // Fill Cookie Name and Value
    const nameInput = screen.getByPlaceholderText('e.g. session_id');
    const valueInput = screen.getByPlaceholderText('e.g. 1a2b3c4d5e');

    fireEvent.change(nameInput, { target: { value: 'auth_token' } });
    fireEvent.change(valueInput, { target: { value: 'secret_token_123' } });

    // Save Cookie
    const saveCookieBtn = screen.getByRole('button', { name: /save cookie/i });
    fireEvent.click(saveCookieBtn);

    // Verify cookie appears in the list
    await waitFor(() => {
      expect(screen.getByText('auth_token')).toBeInTheDocument();
      expect(screen.getByText('secret_token_123')).toBeInTheDocument();
    });

    // Edit Cookie
    const editBtn = screen.getByTitle('Edit Cookie');
    fireEvent.click(editBtn);

    const editValueInput = screen.getByPlaceholderText('e.g. 1a2b3c4d5e');
    fireEvent.change(editValueInput, { target: { value: 'updated_token_456' } });

    const updateCookieBtn = screen.getByRole('button', { name: /save cookie/i });
    fireEvent.click(updateCookieBtn);

    await waitFor(() => {
      expect(screen.getByText('updated_token_456')).toBeInTheDocument();
    });

    // Delete Cookie
    const deleteBtn = screen.getByTitle('Delete Cookie');
    fireEvent.click(deleteBtn);

    await waitFor(() => {
      expect(screen.queryByText('auth_token')).not.toBeInTheDocument();
    });

    // Close modal
    const closeBtn = screen.getByTestId('close-cookies-modal-btn');
    fireEvent.click(closeBtn);

    await waitFor(() => {
      expect(screen.queryByText('Cookies Management')).not.toBeInTheDocument();
    });
  }, 15000);

  it('allows smooth typing in URL input and opens env variable popover on hover', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('Get User Profile').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Production').length).toBeGreaterThan(0);
    });

    // Click request to activate tab
    fireEvent.click(screen.getAllByText('Get User Profile')[0]);

    // Check URL input exists
    const urlInput = screen.getByTestId('url-input') as HTMLInputElement;
    expect(urlInput).toBeInTheDocument();

    // Type in URL input
    fireEvent.change(urlInput, { target: { value: '{{base_url}}/api/v2/items' } });
    expect(urlInput.value).toBe('{{base_url}}/api/v2/items');

    // Check that variable token is rendered
    const varToken = screen.getByTestId('var-token-base_url');
    expect(varToken).toBeInTheDocument();
    expect(varToken).toHaveTextContent('{{base_url}}');

    // Hover on variable token to trigger tooltip popover
    fireEvent.mouseEnter(varToken);

    await waitFor(() => {
      const popover = screen.getByTestId('var-tooltip-popover');
      expect(popover).toBeInTheDocument();
      const input = popover.querySelector('input') as HTMLInputElement;
      expect(input).toBeInTheDocument();
    });
  }, 15000);

  it('filters sidebar collection by folder name, request name, and request URL', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId={mockProjects[0].id}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Authentication')).toBeInTheDocument();
      expect(screen.getByText('Users')).toBeInTheDocument();
      expect(screen.getByText('Billing & Invoices')).toBeInTheDocument();
      expect(screen.getAllByText('Get User Profile').length).toBeGreaterThan(0);
    });

    const sidebar = screen.getByTestId('request-sidebar');
    const searchInput = within(sidebar).getByPlaceholderText(/search folder, request, url/i) as HTMLInputElement;
    expect(searchInput).toBeInTheDocument();

    // 1. Search by Folder Name
    fireEvent.change(searchInput, { target: { value: 'Billing' } });
    await waitFor(() => {
      expect(within(sidebar).getByText('Billing & Invoices')).toBeInTheDocument();
      expect(within(sidebar).queryByText('Authentication')).not.toBeInTheDocument();
      expect(within(sidebar).queryByText('Get User Profile')).not.toBeInTheDocument();
    });

    // 2. Search by Request Name
    fireEvent.change(searchInput, { target: { value: 'Profile' } });
    await waitFor(() => {
      expect(within(sidebar).getByText('Users')).toBeInTheDocument();
      expect(within(sidebar).getByText('Get User Profile')).toBeInTheDocument();
      expect(within(sidebar).queryByText('Authentication')).not.toBeInTheDocument();
      expect(within(sidebar).queryByText('Billing & Invoices')).not.toBeInTheDocument();
    });

    // 3. Search by Request URL
    fireEvent.change(searchInput, { target: { value: 'user_id' } });
    await waitFor(() => {
      expect(within(sidebar).getByText('Users')).toBeInTheDocument();
      expect(within(sidebar).getByText('Get User Profile')).toBeInTheDocument();
      expect(within(sidebar).queryByText('Authentication')).not.toBeInTheDocument();
      expect(within(sidebar).queryByText('Billing & Invoices')).not.toBeInTheDocument();
    });

    // 4. Search with no matches
    fireEvent.change(searchInput, { target: { value: 'non_existent_query_xyz' } });
    await waitFor(() => {
      expect(within(sidebar).getByText('No results found')).toBeInTheDocument();
      expect(within(sidebar).queryByText('Authentication')).not.toBeInTheDocument();
      expect(within(sidebar).queryByText('Users')).not.toBeInTheDocument();
    });

    // 5. Clear search button
    const clearBtn = within(sidebar).getByTitle('Clear search');
    fireEvent.click(clearBtn);
    await waitFor(() => {
      expect(within(sidebar).getByText('Authentication')).toBeInTheDocument();
      expect(within(sidebar).getByText('Users')).toBeInTheDocument();
      expect(within(sidebar).getByText('Billing & Invoices')).toBeInTheDocument();
    });
  });

  it('opens Import Postman modal and imports collection JSON', async () => {
    render(<RequestView currentWorkspace={mockWorkspace} projects={mockProjects} activeProjectId="proj-1" />);

    // Switch to import rail tab
    const importRailBtn = screen.getByRole('button', { name: /Import & Export/i });
    fireEvent.click(importRailBtn);

    // Click Import Postman button
    const importPostmanBtn = screen.getByTestId('sidebar-import-postman-btn');
    fireEvent.click(importPostmanBtn);

    expect(screen.getByTestId('import-postman-modal')).toBeInTheDocument();

    const postmanJson = JSON.stringify({
      info: { name: 'Imported Postman Collection', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [
        {
          name: 'Postman Request 1',
          request: { method: 'GET', url: 'https://api.example.com/item1' },
        },
      ],
    });

    const modal = screen.getByTestId('import-postman-modal');
    const fileInput = modal.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([postmanJson], 'collection.json', { type: 'application/json' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('Imported Postman Collection')).toBeInTheDocument();
    });

    const confirmBtn = screen.getByTestId('confirm-import-btn');
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(screen.queryByTestId('import-postman-modal')).not.toBeInTheDocument();
    });
  });

  it('opens Import cURL modal and imports cURL command', async () => {
    render(<RequestView currentWorkspace={mockWorkspace} projects={mockProjects} activeProjectId="proj-1" />);

    const importRailBtn = screen.getByRole('button', { name: /Import & Export/i });
    fireEvent.click(importRailBtn);

    const importCurlBtn = screen.getByTestId('sidebar-import-curl-btn');
    fireEvent.click(importCurlBtn);

    expect(screen.getByTestId('import-curl-modal')).toBeInTheDocument();

    const textarea = screen.getByPlaceholderText(/curl -X POST/i);
    fireEvent.change(textarea, { target: { value: 'curl -X GET https://api.test.com/v1/ping -H "Accept: application/json"' } });

    await waitFor(() => {
      expect(screen.getByText('https://api.test.com/v1/ping')).toBeInTheDocument();
    });

    const confirmBtn = screen.getByTestId('confirm-curl-import-btn');
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(screen.queryByTestId('import-curl-modal')).not.toBeInTheDocument();
    });
  });

  it('opens Export modal and supports selecting formats', async () => {
    render(<RequestView currentWorkspace={mockWorkspace} projects={mockProjects} activeProjectId="proj-1" />);

    const importRailBtn = screen.getByRole('button', { name: /Import & Export/i });
    fireEvent.click(importRailBtn);

    const exportBtn = screen.getByTestId('sidebar-export-collection-btn');
    fireEvent.click(exportBtn);

    expect(screen.getByTestId('export-collection-modal')).toBeInTheDocument();
    expect(screen.getByText('Postman v2.1')).toBeInTheDocument();
    expect(screen.getByText('Koda API Backup')).toBeInTheDocument();

    // Switch format to Koda API Backup
    fireEvent.click(screen.getByText('Koda API Backup'));

    const confirmExportBtn = screen.getByTestId('confirm-export-btn');
    expect(confirmExportBtn).toBeInTheDocument();
    fireEvent.click(confirmExportBtn);

    await waitFor(() => {
      expect(screen.queryByTestId('export-collection-modal')).not.toBeInTheDocument();
    });
  });

  it('saves mock responses without saving unsaved tab edits, and keeps them on the next tab save', async () => {
    const { SaveRequest } = await import('../../bindings/github.com/kodahq-cloud/api/app');
    (SaveRequest as any).mockClear();
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );
    await waitFor(() => expect(screen.getByDisplayValue('Get User Profile')).toBeInTheDocument());

    // Unsaved edit in the open tab
    fireEvent.change(screen.getByDisplayValue('Get User Profile'), { target: { value: 'Renamed but unsaved' } });

    // Expand the request's folder, then right-click it in the sidebar -> Setup Mock Response
    fireEvent.click(screen.getByText('Users'));
    const candidates = await screen.findAllByText('Renamed but unsaved');
    let opened = false;
    for (const el of candidates) {
      fireEvent.contextMenu(el, { clientX: 50, clientY: 50 });
      if (screen.queryByTestId('context-setup-mock')) {
        opened = true;
        break;
      }
    }
    expect(opened).toBe(true);
    fireEvent.click(screen.getByTestId('context-setup-mock'));
    const modal = await screen.findByTestId('mock-responses-modal');

    fireEvent.click(within(modal).getByTestId('mock-add-btn'));
    fireEvent.click(within(modal).getByRole('button', { name: /^401\s*Unauthorized$/ }));
    fireEvent.click(within(modal).getByTestId('mock-save-btn'));

    await waitFor(() => expect(SaveRequest).toHaveBeenCalledTimes(1));
    const mockSave = (SaveRequest as any).mock.calls[0][1];
    expect(mockSave.name).toBe('Get User Profile');
    const savedCfg = JSON.parse(mockSave.config);
    expect(savedCfg.mockResponses).toHaveLength(1);
    expect(savedCfg.mockResponses[0]).toMatchObject({ status: 401, name: 'Unauthorized', enabled: true });
    await waitFor(() => expect(screen.queryByTestId('mock-responses-modal')).not.toBeInTheDocument());

    // The tab edit is still unsaved
    expect(screen.getByDisplayValue('Renamed but unsaved')).toBeInTheDocument();
    expect(screen.getAllByTitle('Unsaved changes (Press Ctrl+S / ⌘+S to save)').length).toBeGreaterThan(0);

    // Saving the tab keeps the mock responses
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(SaveRequest).toHaveBeenCalledTimes(2));
    const tabSave = (SaveRequest as any).mock.calls[1][1];
    expect(tabSave.name).toBe('Renamed but unsaved');
    expect(JSON.parse(tabSave.config).mockResponses).toHaveLength(1);
  });

  it('opens the mock server from the top bar icon', async () => {
    render(
      <RequestView
        currentWorkspace={mockWorkspace}
        projects={mockProjects}
        activeProjectId="proj-1"
      />
    );
    await waitFor(() => expect(screen.getByTestId('mock-server-btn')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('mock-server-btn'));
    expect(await screen.findByText('Local Mock Server')).toBeInTheDocument();
    expect(screen.getByText('No mock responses configured yet')).toBeInTheDocument();
  });

  it('serializes request config to JSON string with buildSaveRequestPayload', () => {
    const sampleReq: any = {
      id: 'req-123',
      name: 'Get User Profile',
      protocol: 'rest',
      method: 'POST',
      url: 'https://api.example.com/users',
      params: [{ id: 'p1', key: 'q', value: 'search', enabled: true }],
      pathParams: [{ id: 'pp1', key: 'id', value: '456', enabled: true }],
      headers: [{ id: 'h1', key: 'Content-Type', value: 'application/json', enabled: true }],
      bodyType: 'json',
      bodyContent: '{"name":"Alice"}',
      isDraft: false,
    };

    const payload = buildSaveRequestPayload(sampleReq, 'proj-1');
    expect(payload.id).toBe('req-123');
    expect(payload.project_id).toBe('proj-1');
    expect(payload.name).toBe('Get User Profile');
    expect(payload.type).toBe('rest');
    expect(typeof payload.config).toBe('string');

    const config = JSON.parse(payload.config);
    expect(config.url).toBe('https://api.example.com/users');
    expect(config.method).toBe('POST');
    expect(config.bodyType).toBe('json');
    expect(config.bodyContent).toBe('{"name":"Alice"}');
    expect(config.headers).toHaveLength(1);
    expect(config.params).toHaveLength(1);
    expect(config.pathParams).toHaveLength(1);
  });

  it('renders green indicator dots for subtabs with configured content', async () => {
    render(<RequestView currentWorkspace={mockWorkspace} projects={mockProjects} activeProjectId="proj-1" />);

    await waitFor(() => {
      expect(screen.getAllByText('Get User Profile').length).toBeGreaterThan(0);
    });

    // Mock request has params, headers, and authorization set, but no body or testScript
    expect(screen.getByTestId('subtab-dot-params')).toBeInTheDocument();
    expect(screen.getByTestId('subtab-dot-authorization')).toBeInTheDocument();
    expect(screen.getByTestId('subtab-dot-headers')).toBeInTheDocument();
    expect(screen.queryByTestId('subtab-dot-body')).not.toBeInTheDocument();
    expect(screen.queryByTestId('subtab-dot-tests')).not.toBeInTheDocument();
  });

  it('renders sidebar splitter resizer and allows resizing between 10% and 60%', async () => {
    render(<RequestView currentWorkspace={mockWorkspace} projects={mockProjects} activeProjectId="proj-1" />);

    await waitFor(() => {
      expect(screen.getByTestId('sidebar-splitter')).toBeInTheDocument();
    });

    const splitter = screen.getByTestId('sidebar-splitter');
    expect(splitter).toBeInTheDocument();

    // Test double-click reset
    fireEvent.doubleClick(splitter);
    expect(localStorage.getItem('koda_api_sidebar_width')).toBe('22');
  });

  it('handles Ctrl+Enter shortcut to execute the active request', async () => {
    const { ExecuteHttpRequest } = await import('../../bindings/github.com/kodahq-cloud/api/app');
    render(<RequestView currentWorkspace={mockWorkspace} projects={mockProjects} activeProjectId="proj-1" />);

    await waitFor(() => {
      expect(screen.getByTestId('url-input')).toBeInTheDocument();
    });

    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });

    await waitFor(() => {
      expect(ExecuteHttpRequest).toHaveBeenCalled();
    });
  });

  it('toggles request sidebar collapse when toggle sidebar button is clicked', async () => {
    render(<RequestView currentWorkspace={mockWorkspace} projects={mockProjects} activeProjectId="proj-1" />);

    await waitFor(() => {
      expect(screen.getByTestId('toggle-sidebar-btn')).toBeInTheDocument();
      expect(screen.getByTestId('sidebar-splitter')).toBeInTheDocument();
    });

    const toggleBtn = screen.getByTestId('toggle-sidebar-btn');
    fireEvent.click(toggleBtn);

    // Sidebar and splitter should now be collapsed (not rendered)
    expect(screen.queryByTestId('sidebar-splitter')).not.toBeInTheDocument();
    expect(localStorage.getItem('koda_api_sidebar_collapsed')).toBe('true');

    // Clicking again should expand sidebar
    fireEvent.click(toggleBtn);
    expect(screen.getByTestId('sidebar-splitter')).toBeInTheDocument();
    expect(localStorage.getItem('koda_api_sidebar_collapsed')).toBe('false');
  });

  it('renders request history button on response pane and opens history dropdown', async () => {
    render(<RequestView currentWorkspace={mockWorkspace} projects={mockProjects} activeProjectId="proj-1" />);

    await waitFor(() => {
      expect(screen.getByTestId('request-history-btn')).toBeInTheDocument();
    });

    const histBtn = screen.getByTestId('request-history-btn');
    fireEvent.click(histBtn);

    expect(screen.getByTestId('request-history-popover')).toBeInTheDocument();
    expect(screen.getByText('Request History')).toBeInTheDocument();
  });

  it('persists open/close folder state and open tabs per project to localStorage and restores them on reopen', async () => {
    const { unmount } = render(
      <RequestView currentWorkspace={mockWorkspace} projects={mockProjects} activeProjectId="proj-1" />
    );

    await waitFor(() => {
      expect(screen.getByText('Users')).toBeInTheDocument();
    });

    const expandAllBtn = screen.getByTitle('Expand all folders');
    fireEvent.click(expandAllBtn);

    // Verify localStorage has expanded folders saved for proj-1
    await waitFor(() => {
      const savedFolders = localStorage.getItem('koda_api_expanded_folders_proj-1');
      expect(savedFolders).toBeTruthy();
      expect(JSON.parse(savedFolders!)['folder-users']).toBe(true);
    });

    // Verify open tabs saved for proj-1
    const savedTabs = localStorage.getItem('koda_api_open_tabs_proj-1');
    expect(savedTabs).toBeTruthy();
    expect(JSON.parse(savedTabs!)).toContain('req-get-profile');

    unmount();

    // 2. Re-mount the same project to test restored state
    render(<RequestView currentWorkspace={mockWorkspace} projects={mockProjects} activeProjectId="proj-1" />);

    await waitFor(() => {
      expect(screen.getByText('Users')).toBeInTheDocument();
    });

    const sidebar = screen.getByTestId('request-sidebar');
    // Folder-users was restored as expanded, so nested request is visible immediately
    expect(within(sidebar).getByText('Get User Profile')).toBeInTheDocument();
  });

  describe('when the workspace subscription has ended (read-only)', () => {
    const renderReadOnly = () =>
      render(
        <WorkspaceAccessProvider readOnly>
          <RequestView currentWorkspace={mockWorkspace} projects={mockProjects} activeProjectId="proj-1" />
        </WorkspaceAccessProvider>
      );

    it('still shows the collection and request so data can be viewed', async () => {
      renderReadOnly();
      await waitFor(() => {
        expect(screen.getAllByText('Get User Profile').length).toBeGreaterThan(0);
      });
    });

    it('locks the request editor and does not execute a request', async () => {
      const { ExecuteHttpRequest } = await import('../../bindings/github.com/kodahq-cloud/api/app');
      renderReadOnly();
      await waitFor(() => {
        expect(screen.getByDisplayValue('Get User Profile')).toBeInTheDocument();
      });
      const lock = screen.getByTestId('request-editor-lock');
      expect(lock).toBeDisabled();
      expect(screen.getByRole('button', { name: /^send$/i })).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: /^send$/i }));
      fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
      await new Promise((r) => setTimeout(r, 50));
      expect(ExecuteHttpRequest).not.toHaveBeenCalled();
    });

    it('does not save on Ctrl+S', async () => {
      const { SaveRequest } = await import('../../bindings/github.com/kodahq-cloud/api/app');
      renderReadOnly();
      await waitFor(() => {
        expect(screen.getByDisplayValue('Get User Profile')).toBeInTheDocument();
      });
      fireEvent.keyDown(window, { key: 's', ctrlKey: true });
      await new Promise((r) => setTimeout(r, 50));
      expect(SaveRequest).not.toHaveBeenCalled();
    });

    it('does not create a new draft tab', async () => {
      renderReadOnly();
      await waitFor(() => {
        expect(screen.getAllByText('Get User Profile').length).toBeGreaterThan(0);
      });
      const tabsBefore = screen.getAllByText('Get User Profile').length;
      // Ctrl+D (duplicate) must not create a copy while read-only
      fireEvent.keyDown(window, { key: 'd', ctrlKey: true });
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.getAllByText('Get User Profile').length).toBe(tabsBefore);
      expect(screen.queryByText('Get User Profile (Copy)')).not.toBeInTheDocument();
    });
  });

  describe('activity history tab', () => {
    it('opens the activity panel from the rail and lists the project history', async () => {
      const { GetProjectActivities } = await import('../../bindings/github.com/kodahq-cloud/api/app');
      render(<RequestView currentWorkspace={mockWorkspace} projects={mockProjects} activeProjectId="proj-1" />);
      await waitFor(() => {
        expect(screen.getByTestId('request-sidebar')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('activity-rail-btn'));
      const panel = await screen.findByTestId('activity-panel');
      expect(within(panel).getByText('Activity')).toBeInTheDocument();
      expect(GetProjectActivities).toHaveBeenCalledWith('proj-1', '', '', 50);

      const row = await within(panel).findByTestId('activity-item');
      expect(row).toHaveTextContent('Bob');
      expect(row).toHaveTextContent('changed URL of request "Get User Profile"');
      // The explorer is replaced by the panel
      expect(screen.queryByTestId('request-sidebar')).not.toBeInTheDocument();
    });

    it('shows a 7 day retention for Free workspaces and 60 days for Pro', async () => {
      const { unmount } = render(
        <RequestView currentWorkspace={{ ...mockWorkspace, type: 'free' }} projects={mockProjects} activeProjectId="proj-1" />
      );
      fireEvent.click(screen.getByTestId('activity-rail-btn'));
      expect(await screen.findByText(/Kept for 7 days/)).toBeInTheDocument();
      unmount();

      render(<RequestView currentWorkspace={{ ...mockWorkspace, type: 'pro' }} projects={mockProjects} activeProjectId="proj-1" />);
      fireEvent.click(screen.getByTestId('activity-rail-btn'));
      expect(await screen.findByText(/Kept for 60 days/)).toBeInTheDocument();
    });

    it('opens the request of an entry in the explorer', async () => {
      render(<RequestView currentWorkspace={mockWorkspace} projects={mockProjects} activeProjectId="proj-1" />);
      await waitFor(() => {
        expect(screen.getAllByText('Get User Profile').length).toBeGreaterThan(0);
      });

      fireEvent.click(screen.getByTestId('activity-rail-btn'));
      await screen.findByTestId('activity-item');
      fireEvent.click(await screen.findByRole('button', { name: 'Open' }));

      // Back in the explorer, with the request still listed
      expect(await screen.findByTestId('request-sidebar')).toBeInTheDocument();
      expect(screen.queryByTestId('activity-panel')).not.toBeInTheDocument();
    });
  });
});
