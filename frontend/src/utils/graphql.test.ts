import { describe, it, expect } from 'vitest';
import { parseGraphQLSchema, formatGraphQLQuery } from './graphql';

describe('graphql utils', () => {
  it('parses standard introspection schema into queries, mutations, and types', () => {
    const introspection = {
      data: {
        __schema: {
          queryType: { name: 'Query' },
          mutationType: { name: 'Mutation' },
          types: [
            {
              name: 'Query',
              fields: [
                {
                  name: 'getUser',
                  args: [{ name: 'id', type: { kind: 'NON_NULL', ofType: { name: 'ID' } } }],
                  type: { name: 'User' },
                },
              ],
            },
            {
              name: 'Mutation',
              fields: [
                {
                  name: 'createUser',
                  args: [{ name: 'name', type: { name: 'String' } }],
                  type: { name: 'User' },
                },
              ],
            },
            {
              name: 'User',
              kind: 'OBJECT',
              fields: [
                { name: 'id', type: { name: 'ID' } },
                { name: 'name', type: { name: 'String' } },
              ],
            },
          ],
        },
      },
    };

    const parsed = parseGraphQLSchema(introspection);
    expect(parsed.queries.length).toBe(1);
    expect(parsed.queries[0].name).toBe('getUser');
    expect(parsed.queries[0].args[0].name).toBe('id');
    expect(parsed.queries[0].returnType).toBe('User');

    expect(parsed.mutations.length).toBe(1);
    expect(parsed.mutations[0].name).toBe('createUser');

    expect(parsed.types.length).toBe(1);
    expect(parsed.types[0].name).toBe('User');
  });

  it('formats GraphQL queries with clean indentation', () => {
    const raw = 'query MyQuery{users{id name email}}';
    const formatted = formatGraphQLQuery(raw);
    expect(formatted).toBe('query MyQuery{\n  users{\n    id name email\n  }\n}');
  });
});

