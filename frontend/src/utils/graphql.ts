/**
 * Standard GraphQL Introspection Query
 */
export const GRAPHQL_INTROSPECTION_QUERY = `query IntrospectionQuery {
  __schema {
    queryType { name }
    mutationType { name }
    subscriptionType { name }
    types {
      name
      kind
      description
      fields(includeDeprecated: true) {
        name
        description
        args {
          name
          description
          type {
            name
            kind
            ofType {
              name
              kind
              ofType { name kind }
            }
          }
        }
        type {
          name
          kind
          ofType {
            name
            kind
            ofType { name kind }
          }
        }
      }
    }
  }
}`;

export interface GraphQLFieldArg {
  name: string;
  type: string;
}

export interface GraphQLField {
  name: string;
  description?: string;
  args: GraphQLFieldArg[];
  returnType: string;
}

export interface GraphQLTypeSummary {
  name: string;
  kind: string;
  description?: string;
  fields: GraphQLField[];
}

export interface ParsedGraphQLSchema {
  queries: GraphQLField[];
  mutations: GraphQLField[];
  subscriptions: GraphQLField[];
  types: GraphQLTypeSummary[];
}

function resolveTypeName(typeObj: any): string {
  if (!typeObj) return 'unknown';
  if (typeObj.name) return typeObj.name;
  if (typeObj.kind === 'NON_NULL') {
    return `${resolveTypeName(typeObj.ofType)}!`;
  }
  if (typeObj.kind === 'LIST') {
    return `[${resolveTypeName(typeObj.ofType)}]`;
  }
  return typeObj.ofType ? resolveTypeName(typeObj.ofType) : 'unknown';
}

/**
 * Parse GraphQL Introspection JSON response into structured queries, mutations, subscriptions, and types
 */
export function parseGraphQLSchema(introspectionData: any): ParsedGraphQLSchema {
  const schema = introspectionData?.data?.__schema || introspectionData?.__schema;
  if (!schema) {
    throw new Error('Invalid GraphQL Introspection result: Missing "__schema" field.');
  }

  const queryTypeName = schema.queryType?.name || 'Query';
  const mutationTypeName = schema.mutationType?.name || 'Mutation';
  const subscriptionTypeName = schema.subscriptionType?.name || 'Subscription';

  const queries: GraphQLField[] = [];
  const mutations: GraphQLField[] = [];
  const subscriptions: GraphQLField[] = [];
  const types: GraphQLTypeSummary[] = [];

  const rawTypes = Array.isArray(schema.types) ? schema.types : [];

  for (const t of rawTypes) {
    // Ignore internal system types starting with double underscore unless specifically inspected
    if (t.name.startsWith('__')) continue;

    const parsedFields: GraphQLField[] = [];
    if (Array.isArray(t.fields)) {
      for (const f of t.fields) {
        const args: GraphQLFieldArg[] = (f.args || []).map((a: any) => ({
          name: a.name,
          type: resolveTypeName(a.type),
        }));
        parsedFields.push({
          name: f.name,
          description: f.description,
          args,
          returnType: resolveTypeName(f.type),
        });
      }
    }

    if (t.name === queryTypeName) {
      queries.push(...parsedFields);
    } else if (t.name === mutationTypeName) {
      mutations.push(...parsedFields);
    } else if (t.name === subscriptionTypeName) {
      subscriptions.push(...parsedFields);
    } else if (t.kind === 'OBJECT' || t.kind === 'INPUT_OBJECT' || t.kind === 'INTERFACE') {
      types.push({
        name: t.name,
        kind: t.kind,
        description: t.description,
        fields: parsedFields,
      });
    }
  }

  return { queries, mutations, subscriptions, types };
}

/**
 * Format / Beautify a GraphQL query with clean indentation
 */
export function formatGraphQLQuery(query: string): string {
  if (!query) return '';
  const normalized = query
    .replace(/\{/g, '{\n')
    .replace(/\}/g, '\n}\n')
    .replace(/\n\s*\n/g, '\n');

  const lines = normalized.split('\n');
  let indent = 0;
  const formatted: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Decrease indent if line begins with closing brace
    if (line.startsWith('}') || line.startsWith(')')) {
      indent = Math.max(0, indent - 1);
    }

    formatted.push('  '.repeat(indent) + line);

    // Increase indent if line ends with opening brace
    if (line.endsWith('{') || line.endsWith('(')) {
      indent++;
    }
  }

  return formatted.join('\n');
}

