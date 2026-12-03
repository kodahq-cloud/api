import { describe, it, expect } from 'vitest';
import { parseOpenApi } from './openapi';

describe('parseOpenApi', () => {
  it('parses OpenAPI 3.0 JSON specification correctly', () => {
    const spec = {
      openapi: '3.0.0',
      info: {
        title: 'Petstore API',
        version: '1.0.0',
      },
      servers: [{ url: 'https://petstore.swagger.io/v2' }],
      paths: {
        '/pet': {
          post: {
            tags: ['pet'],
            summary: 'Add a new pet',
            requestBody: {
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      id: { type: 'integer' },
                      name: { type: 'string', example: 'doggie' },
                    },
                  },
                },
              },
            },
          },
        },
        '/pet/{petId}': {
          get: {
            tags: ['pet'],
            summary: 'Find pet by ID',
            parameters: [
              {
                name: 'petId',
                in: 'path',
                required: true,
                example: 123,
              },
            ],
          },
        },
      },
    };

    const res = parseOpenApi(spec, 'proj-123');
    expect(res.projectName).toBe('Petstore API');
    expect(res.environment).toBeDefined();
    expect(res.environment?.variables[0].value).toBe('https://petstore.swagger.io/v2');
    expect(res.folders.length).toBeGreaterThan(0);
    expect(res.folders[0].name).toBe('pet');
    expect(res.requests.length).toBe(2);

    const postPet = res.requests.find((r) => r.method === 'POST');
    expect(postPet).toBeDefined();
    expect(postPet?.name).toBe('Add a new pet');
    expect(postPet?.bodyType).toBe('json');
    expect(postPet?.bodyContent).toContain('doggie');

    const getPet = res.requests.find((r) => r.method === 'GET');
    expect(getPet).toBeDefined();
    expect(getPet?.url).toBe('{{baseUrl}}/pet/:petId');
    expect(getPet?.pathParams?.some((p) => p.key === 'petId')).toBe(true);
  });

  it('parses Swagger 2.0 specification correctly', () => {
    const swagger = {
      swagger: '2.0',
      info: { title: 'Legacy API' },
      host: 'legacy.example.com',
      basePath: '/api',
      schemes: ['https'],
      paths: {
        '/items': {
          get: {
            summary: 'List items',
            parameters: [
              { name: 'limit', in: 'query', default: 10 },
            ],
          },
        },
      },
    };

    const res = parseOpenApi(swagger, 'proj-legacy');
    expect(res.projectName).toBe('Legacy API');
    expect(res.environment?.variables[0].value).toBe('https://legacy.example.com/api');
    expect(res.requests.length).toBe(1);
    expect(res.requests[0].params[0].key).toBe('limit');
    expect(res.requests[0].params[0].value).toBe('10');
  });

  it('resolves $ref requestBody/schema and custom JSON media types', () => {
    const spec = {
      openapi: '3.0.0',
      info: { title: 'Ref API', version: '1.0.0' },
      components: {
        schemas: {
          UserInput: {
            type: 'object',
            properties: {
              email: { type: 'string', example: 'alice@example.com' },
            },
          },
        },
        requestBodies: {
          CreateUserBody: {
            content: {
              'application/vnd.api+json': {
                schema: { $ref: '#/components/schemas/UserInput' },
              },
            },
          },
        },
      },
      paths: {
        '/users': {
          post: {
            summary: 'Create User',
            requestBody: { $ref: '#/components/requestBodies/CreateUserBody' },
          },
        },
      },
    };

    const res = parseOpenApi(spec, 'proj-ref');
    expect(res.requests).toHaveLength(1);
    expect(res.requests[0].bodyType).toBe('json');
    expect(res.requests[0].body?.type).toBe('json');
    expect(res.requests[0].bodyContent).toContain('"email": "alice@example.com"');
  });
});

