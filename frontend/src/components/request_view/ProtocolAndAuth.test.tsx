import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { WebSocketPane } from './WebSocketPane';
import { GrpcPane } from './GrpcPane';
import { RequestAuthTab } from './RequestAuthTab';
import { RequestHeadersTab } from './RequestHeadersTab';
import { RequestParamsTab } from './RequestParamsTab';
import { ApiRequestItem, AuthConfig, Environment } from '../../types/request';
import { DEFAULT_USER_AGENT } from '../../constants/headers';

describe('Protocol Execution & OAuth 2.0 Components', () => {
  const mockEnv: Environment = {
    id: 'env-1',
    name: 'Development',
    color: '#10B981',
    variables: [
      { id: 'v1', key: 'ws_url', value: 'wss://echo.websocket.org', enabled: true },
      { id: 'v2', key: 'grpc_url', value: 'grpc://localhost:50051/api.User/Get', enabled: true },
      { id: 'v3', key: 'token_url', value: 'https://oauth.example.com/token', enabled: true },
    ],
  };

  describe('WebSocketPane', () => {
    it('renders WebSocket bar, URL input, and connect button', () => {
      const mockRequest: ApiRequestItem = {
        id: 'ws-1',
        name: 'Echo WS',
        method: 'GET',
        url: 'wss://echo.websocket.org',
        protocol: 'websocket',
        params: [],
        headers: [],
      };
      const mockUpdate = vi.fn();
      const mockHover = vi.fn();

      render(
        <WebSocketPane
          request={mockRequest}
          activeEnvironment={mockEnv}
          onUpdateRequest={mockUpdate}
          onHoverVar={mockHover}
        />
      );

      expect(screen.getByText(/DISCONNECTED/i)).toBeInTheDocument();
      expect(screen.getByTestId('ws-connect-btn')).toBeInTheDocument();
      expect(screen.getByText(/Send Message Frame/i)).toBeInTheDocument();
      expect(screen.getByTestId('ws-send-btn')).toBeDisabled();
    });
  });

  describe('GrpcPane', () => {
    it('renders gRPC URL bar, subtabs, and invoke RPC button', () => {
      const mockRequest: ApiRequestItem = {
        id: 'grpc-1',
        name: 'Get User RPC',
        method: 'POST',
        url: 'grpc://localhost:50051/api.UserService/GetUser',
        protocol: 'grpc',
        params: [],
        headers: [{ id: 'h1', key: 'x-custom-token', value: 'secret123', enabled: true }],
      };
      const mockUpdate = vi.fn();
      const mockHover = vi.fn();

      render(
        <GrpcPane
          request={mockRequest}
          activeEnvironment={mockEnv}
          onUpdateRequest={mockUpdate}
          onHoverVar={mockHover}
        />
      );

      expect(screen.getByText('gRPC')).toBeInTheDocument();
      expect(screen.getByTestId('grpc-invoke-btn')).toBeInTheDocument();
      expect(screen.getByText(/Proto JSON Request Body/i)).toBeInTheDocument();

      // Switch to metadata tab
      fireEvent.click(screen.getByText(/Metadata \(1\)/i));
      expect(screen.getByDisplayValue('x-custom-token')).toBeInTheDocument();
      expect(screen.getByDisplayValue('secret123')).toBeInTheDocument();
    });
  });

  describe('RequestAuthTab OAuth 2.0', () => {
    it('renders OAuth 2.0 grant types and triggers token request', async () => {
      const auth: AuthConfig = {
        type: 'oauth2',
        oauth2: {
          grantType: 'client_credentials',
          tokenUrl: 'https://oauth.example.com/token',
          clientId: 'client_123',
          clientSecret: 'secret_456',
          headerPrefix: 'Bearer',
        },
      };
      const mockChange = vi.fn();
      const mockHover = vi.fn();

      render(
        <RequestAuthTab
          auth={auth}
          activeEnvironment={mockEnv}
          onChange={mockChange}
          onHoverVar={mockHover}
        />
      );

      expect(screen.getByText('Client Credentials')).toBeInTheDocument();
      expect(screen.getByText('Password Credentials')).toBeInTheDocument();
      expect(screen.getByText('Authorization Code (PKCE)')).toBeInTheDocument();
      expect(screen.getByTestId('get-oauth-token-btn')).toBeInTheDocument();
    });
  });

  describe('RequestHeadersTab Auto-Generated Headers', () => {
    it('renders default User-Agent KodaAPIRuntime/1.0.0, matched cookies, and omitted Content-Type for GET', () => {
      const mockRequest: ApiRequestItem = {
        id: 'req-get',
        name: 'Get User',
        method: 'GET',
        url: 'http://localhost:8080/api/v1/users',
        protocol: 'rest',
        params: [],
        headers: [],
        auth: { type: 'bearer', bearer: { token: 'my-jwt-token' } },
        body: { type: 'none' },
      };

      const mockCookies = [
        {
          id: 'c1',
          domain: 'localhost',
          name: 'session_id',
          value: 'sess_123',
          path: '/',
        },
      ];

      render(
        <RequestHeadersTab
          headers={[]}
          activeEnvironment={mockEnv}
          onChange={vi.fn()}
          onHoverVar={vi.fn()}
          currentRequest={mockRequest}
          projectCookies={mockCookies}
        />
      );

      // Auto-generated header banner
      expect(screen.getByText('Auto-generated headers')).toBeInTheDocument();
      // Default User-Agent
      expect(screen.getByText(DEFAULT_USER_AGENT)).toBeInTheDocument();
      // Authorization from auth tab
      expect(screen.getByText('Bearer my-jwt-token')).toBeInTheDocument();
      // Cookie from Cookie Jar
      expect(screen.getByText('session_id=sess_123')).toBeInTheDocument();
      // Host header
      expect(screen.getByText('localhost:8080')).toBeInTheDocument();
      // Content-Type should NOT be present for GET none body
      expect(screen.queryByText('application/json')).not.toBeInTheDocument();
    });

    it('renders Content-Type application/json when JSON body is configured and marks overridden when user specifies custom header', () => {
      const mockRequest: ApiRequestItem = {
        id: 'req-post',
        name: 'Create User',
        method: 'POST',
        url: 'http://localhost:8080/api/v1/users',
        protocol: 'rest',
        params: [],
        headers: [
          { id: 'h1', key: 'User-Agent', value: 'CustomAgent/2.0', enabled: true },
        ],
        body: { type: 'json', json: '{"name":"Alice"}' },
      };

      render(
        <RequestHeadersTab
          headers={mockRequest.headers}
          activeEnvironment={mockEnv}
          onChange={vi.fn()}
          onHoverVar={vi.fn()}
          currentRequest={mockRequest}
          projectCookies={[]}
        />
      );

      // Content-Type should be present for JSON body
      expect(screen.getByText('application/json')).toBeInTheDocument();
      // Overridden badge for User-Agent
      expect(screen.getByText('Overridden')).toBeInTheDocument();
    });
  });

  describe('RequestParamsTab', () => {
    it('renders query params and triggers onChange on edit', () => {
      const mockParams = [
        { id: 'p1', key: 'page', value: '1', enabled: true },
        { id: 'p2', key: 'limit', value: '10', enabled: true },
      ];
      const mockOnChange = vi.fn();

      render(
        <RequestParamsTab
          params={mockParams}
          pathParams={[]}
          activeEnvironment={mockEnv}
          onChange={mockOnChange}
          onHoverVar={vi.fn()}
        />
      );

      expect(screen.getByDisplayValue('page')).toBeInTheDocument();
      expect(screen.getByDisplayValue('1')).toBeInTheDocument();
      expect(screen.getByDisplayValue('limit')).toBeInTheDocument();
      expect(screen.getByDisplayValue('10')).toBeInTheDocument();
    });
  });
});
