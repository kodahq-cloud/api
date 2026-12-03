import { ApiRequestItem, Environment } from '../types/request';
import { stripJsonComments } from './jsonComments';

export type SnippetLanguage =
  | 'curl'
  | 'javascript_fetch'
  | 'javascript_axios'
  | 'nodejs_http'
  | 'python_requests'
  | 'python_http_client'
  | 'go_native'
  | 'php_curl'
  | 'php_guzzle'
  | 'java_okhttp'
  | 'csharp_httpclient'
  | 'dart_http'
  | 'rust_reqwest';

export interface SnippetLanguageOption {
  id: SnippetLanguage;
  name: string;
  label: string;
  category: string;
  prismLang: string;
}

export const SNIPPET_LANGUAGES: SnippetLanguageOption[] = [
  { id: 'curl', name: 'cURL', label: 'cURL (bash)', category: 'Shell', prismLang: 'bash' },
  { id: 'javascript_fetch', name: 'JavaScript (Fetch)', label: 'JavaScript (Fetch)', category: 'JavaScript', prismLang: 'javascript' },
  { id: 'javascript_axios', name: 'JavaScript (Axios)', label: 'JavaScript (Axios)', category: 'JavaScript', prismLang: 'javascript' },
  { id: 'nodejs_http', name: 'Node.js (http)', label: 'Node.js (Native HTTP)', category: 'Node.js', prismLang: 'javascript' },
  { id: 'python_requests', name: 'Python (requests)', label: 'Python (Requests)', category: 'Python', prismLang: 'python' },
  { id: 'python_http_client', name: 'Python (http.client)', label: 'Python (http.client)', category: 'Python', prismLang: 'python' },
  { id: 'go_native', name: 'Go (net/http)', label: 'Go (net/http)', category: 'Go', prismLang: 'go' },
  { id: 'php_curl', name: 'PHP (cURL)', label: 'PHP (cURL)', category: 'PHP', prismLang: 'php' },
  { id: 'php_guzzle', name: 'PHP (Guzzle)', label: 'PHP (Guzzle)', category: 'PHP', prismLang: 'php' },
  { id: 'java_okhttp', name: 'Java (OkHttp)', label: 'Java (OkHttp)', category: 'Java', prismLang: 'java' },
  { id: 'csharp_httpclient', name: 'C# (HttpClient)', label: 'C# (HttpClient)', category: 'C#', prismLang: 'csharp' },
  { id: 'dart_http', name: 'Dart (http)', label: 'Dart (http)', category: 'Dart', prismLang: 'dart' },
  { id: 'rust_reqwest', name: 'Rust (reqwest)', label: 'Rust (reqwest)', category: 'Rust', prismLang: 'rust' },
];

function substituteEnv(text: string, env: Environment | null): string {
  if (!text || !env?.variables) return text;
  let res = text;
  for (const v of env.variables) {
    if (v.enabled && v.key) {
      res = res.replace(new RegExp(`{{${v.key}}}`, 'g'), v.value || '');
    }
  }
  return res;
}

function resolveFullUrl(req: ApiRequestItem, env: Environment | null): string {
  let url = substituteEnv(req.url || '', env);
  const pathParams = req.pathParams || [];
  for (const p of pathParams) {
    if (p.enabled && p.key) {
      const pathRegex = new RegExp(`:${p.key}(?=[/?#]|$)`, 'g');
      const substitutedVal = substituteEnv(p.value || '', env);
      url = url.replace(pathRegex, encodeURIComponent(substitutedVal));
    }
  }

  const queryParams = (req.params || [])
    .filter((p) => p.enabled && p.key)
    .map((p) => `${encodeURIComponent(substituteEnv(p.key, env))}=${encodeURIComponent(substituteEnv(p.value || '', env))}`)
    .join('&');

  if (queryParams) {
    url += (url.includes('?') ? '&' : '?') + queryParams;
  }
  return url || 'https://api.example.com';
}

function resolveHeaders(req: ApiRequestItem, env: Environment | null): Record<string, string> {
  const headers: Record<string, string> = {};
  (req.headers || [])
    .filter((h) => h.enabled && h.key)
    .forEach((h) => {
      headers[substituteEnv(h.key, env)] = substituteEnv(h.value || '', env);
    });

  const auth = req.auth;
  const authType = auth?.type || req.authType || 'none';
  const authData = req.authData;

  const hasHeader = (k: string) => Object.keys(headers).some((x) => x.toLowerCase() === k.toLowerCase());

  if (authType === 'bearer') {
    const token = auth?.token || auth?.bearer?.token || authData?.bearerToken;
    if (token && !hasHeader('Authorization')) {
      headers['Authorization'] = `Bearer ${substituteEnv(token, env)}`;
    }
  } else if (authType === 'basic') {
    const u = auth?.username ?? auth?.basic?.username ?? authData?.username ?? '';
    const p = auth?.password ?? auth?.basic?.password ?? authData?.password ?? '';
    if ((u || p) && !hasHeader('Authorization')) {
      let b64 = '';
      try {
        b64 = btoa(`${substituteEnv(u, env)}:${substituteEnv(p, env)}`);
      } catch {
        b64 = `${u}:${p}`;
      }
      headers['Authorization'] = `Basic ${b64}`;
    }
  } else if (authType === 'apikey') {
    const k = typeof auth?.apiKey === 'string' ? auth.apiKey : auth?.apiKey?.key || authData?.apiKeyName;
    const v = auth?.apiValue ?? (typeof auth?.apiKey === 'object' ? auth?.apiKey?.value : undefined) ?? authData?.apiKeyValue;
    const addTo = auth?.addTo || (typeof auth?.apiKey === 'object' ? auth?.apiKey?.addTo : undefined) || authData?.apiKeyAddTo || 'header';
    if (k && v && addTo !== 'query' && !hasHeader(k)) {
      headers[substituteEnv(k, env)] = substituteEnv(v, env);
    }
  } else if (authType === 'oauth2') {
    const token = auth?.oauth2?.accessToken || auth?.token;
    const prefix = auth?.oauth2?.headerPrefix || auth?.headerPrefix || 'Bearer';
    if (token && !hasHeader('Authorization')) {
      headers['Authorization'] = `${prefix} ${substituteEnv(token, env)}`.trim();
    }
  }

  const bType = req.body?.type || req.bodyType;
  if (!hasHeader('Content-Type')) {
    if (bType === 'json' || bType === 'graphql') {
      headers['Content-Type'] = 'application/json';
    } else if (bType === 'x-www-form-urlencoded') {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    } else if (bType === 'raw') {
      const rt = req.body?.rawType || 'json';
      if (rt === 'xml') headers['Content-Type'] = 'application/xml';
      else if (rt === 'html') headers['Content-Type'] = 'text/html';
      else if (rt === 'text') headers['Content-Type'] = 'text/plain';
      else headers['Content-Type'] = 'application/json';
    }
  }

  return headers;
}

function resolveBody(req: ApiRequestItem, env: Environment | null): string {
  const bType = req.body?.type || req.bodyType;
  if (bType === 'json') {
    return stripJsonComments(substituteEnv(req.body?.json || req.body?.raw || req.bodyContent || '', env));
  }
  if (bType === 'raw') {
    const rawType = req.body?.rawType || 'json';
    const rawContent = substituteEnv(req.body?.raw || req.bodyContent || '', env);
    return rawType === 'json' ? stripJsonComments(rawContent) : rawContent;
  }
  if (bType === 'graphql') {
    const query = substituteEnv(req.body?.graphql?.query || req.body?.graphqlQuery || req.bodyContent || '', env);
    let variables: any = {};
    try {
      const rawVars = req.body?.graphql?.variables || req.body?.graphqlVariables;
      if (rawVars) variables = JSON.parse(substituteEnv(rawVars, env));
    } catch {}
    return JSON.stringify({ query, variables }, null, 2);
  }
  if (bType === 'x-www-form-urlencoded') {
    const items = req.body?.urlEncoded || req.body?.urlencoded || [];
    return items
      .filter((u: any) => u.enabled && u.key)
      .map((u: any) => `${encodeURIComponent(substituteEnv(u.key, env))}=${encodeURIComponent(substituteEnv(u.value || '', env))}`)
      .join('&');
  }
  return req.bodyContent || '';
}

export function generateSnippet(
  lang: SnippetLanguage,
  req: ApiRequestItem,
  env: Environment | null
): string {
  const method = (req.method || 'GET').toUpperCase();
  const url = resolveFullUrl(req, env);
  const headers = resolveHeaders(req, env);
  const body = resolveBody(req, env);
  const hasBody = Boolean(body && method !== 'GET' && method !== 'HEAD');

  switch (lang) {
    case 'curl': {
      let cmd = `curl -X ${method} "${url}"`;
      for (const [k, v] of Object.entries(headers)) {
        cmd += ` \\\n  -H "${k}: ${v.replace(/"/g, '\\"')}"`;
      }
      if (hasBody) {
        cmd += ` \\\n  -d '${body.replace(/'/g, "'\\''")}'`;
      }
      return cmd;
    }

    case 'javascript_fetch': {
      const options: any = { method };
      if (Object.keys(headers).length > 0) {
        options.headers = headers;
      }
      if (hasBody) {
        options.body = body;
      }

      return `const url = "${url}";
const options = {
  method: "${method}",
  headers: ${JSON.stringify(headers, null, 4).replace(/\n/g, '\n  ')}${
        hasBody ? `,\n  body: ${JSON.stringify(body)}` : ''
      }
};

try {
  const response = await fetch(url, options);
  const data = await response.json();
  console.log(data);
} catch (error) {
  console.error(error);
}`;
    }

    case 'javascript_axios': {
      return `import axios from 'axios';

const config = {
  method: '${method.toLowerCase()}',
  url: '${url}',
  headers: ${JSON.stringify(headers, null, 4)}${
        hasBody ? `,\n  data: ${JSON.stringify(body)}` : ''
      }
};

axios(config)
  .then((response) => {
    console.log(JSON.stringify(response.data));
  })
  .catch((error) => {
    console.error(error);
  });`;
    }

    case 'nodejs_http': {
      const isHttps = url.startsWith('https:');
      const moduleName = isHttps ? 'https' : 'http';
      return `const ${moduleName} = require('${moduleName}');

const options = {
  method: '${method}',
  headers: ${JSON.stringify(headers, null, 4)}
};

const req = ${moduleName}.request('${url}', options, (res) => {
  let chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => {
    const body = Buffer.concat(chunks);
    console.log(body.toString());
  });
});

req.on('error', (error) => {
  console.error(error);
});
${hasBody ? `\nreq.write(${JSON.stringify(body)});\n` : ''}
req.end();`;
    }

    case 'python_requests': {
      let pyHeaders = '';
      if (Object.keys(headers).length > 0) {
        pyHeaders = `headers = ${JSON.stringify(headers, null, 4)}\n`;
      }
      let pyData = '';
      if (hasBody) {
        pyData = `payload = ${JSON.stringify(body)}\n`;
      }
      return `import requests

url = "${url}"
${pyHeaders}${pyData}
response = requests.request(
    "${method}",
    url,
    ${pyHeaders ? 'headers=headers,' : ''}
    ${hasBody ? 'data=payload,' : ''}
)

print(response.text)`;
    }

    case 'python_http_client': {
      const isHttps = url.startsWith('https:');
      const clientClass = isHttps ? 'HTTPSConnection' : 'HTTPConnection';
      return `import http.client
import urllib.parse

parsed_url = urllib.parse.urlparse("${url}")
conn = http.client.${clientClass}(parsed_url.netloc)

headers = ${JSON.stringify(headers, null, 4)}
payload = ${hasBody ? JSON.stringify(body) : "''"}

path = parsed_url.path or '/'
if parsed_url.query:
    path += '?' + parsed_url.query

conn.request("${method}", path, payload, headers)
res = conn.getresponse()
data = res.read()

print(data.decode("utf-8"))`;
    }

    case 'go_native': {
      let bodyReader = 'nil';
      let stringsImport = '';
      if (hasBody) {
        bodyReader = `strings.NewReader(${JSON.stringify(body)})`;
        stringsImport = '\n\t"strings"';
      }
      let headerLines = '';
      for (const [k, v] of Object.entries(headers)) {
        headerLines += `\treq.Header.Add("${k}", "${v}")\n`;
      }
      return `package main

import (
\t"fmt"
\t"io"
\t"net/http"${stringsImport}
)

func main() {
\turl := "${url}"
\treq, err := http.NewRequest("${method}", url, ${bodyReader})
\tif err != nil {
\t\tpanic(err)
\t}

${headerLines}
\tres, err := http.DefaultClient.Do(req)
\tif err != nil {
\t\tpanic(err)
\t}
\tdefer res.Body.Close()

\tbody, err := io.ReadAll(res.Body)
\tif err != nil {
\t\tpanic(err)
\t}

\tfmt.Println(string(body))
}`;
    }

    case 'php_curl': {
      let headerArray = Object.entries(headers)
        .map(([k, v]) => `    "${k}: ${v.replace(/"/g, '\\"')}",`)
        .join('\n');
      return `<?php

$curl = curl_init();

curl_setopt_array($curl, array(
  CURLOPT_URL => '${url}',
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_ENCODING => '',
  CURLOPT_MAXREDIRS => 10,
  CURLOPT_TIMEOUT => 30,
  CURLOPT_CUSTOMREQUEST => '${method}',
  ${hasBody ? `CURLOPT_POSTFIELDS => ${JSON.stringify(body)},\n  ` : ''}CURLOPT_HTTPHEADER => array(
${headerArray}
  ),
));

$response = curl_exec($curl);
$err = curl_error($curl);

curl_close($curl);

if ($err) {
  echo "cURL Error #:" . $err;
} else {
  echo $response;
}`;
    }

    case 'php_guzzle': {
      return `<?php
require 'vendor/autoload.php';

use GuzzleHttp\\Client;

$client = new Client();
$headers = ${JSON.stringify(headers, null, 4)};
${hasBody ? `$body = ${JSON.stringify(body)};\n` : ''}
$response = $client->request('${method}', '${url}', [
  'headers' => $headers,
  ${hasBody ? "'body' => $body," : ''}
]);

echo $response->getBody();`;
    }

    case 'java_okhttp': {
      let headerCalls = '';
      for (const [k, v] of Object.entries(headers)) {
        headerCalls += `      .addHeader("${k}", "${v}")\n`;
      }
      let bodySnippet = 'null';
      if (hasBody) {
        bodySnippet = `RequestBody.create(mediaType, ${JSON.stringify(body)})`;
      }
      return `import okhttp3.*;
import java.io.IOException;

public class Main {
  public static void main(String[] args) throws IOException {
    OkHttpClient client = new OkHttpClient().newBuilder().build();
    ${
      hasBody
        ? `MediaType mediaType = MediaType.parse("${headers['Content-Type'] || 'application/json'}");\n    RequestBody body = ${bodySnippet};`
        : ''
    }
    Request request = new Request.Builder()
      .url("${url}")
      .method("${method}", ${hasBody ? 'body' : 'null'})
${headerCalls}      .build();

    Response response = client.newCall(request).execute();
    System.out.println(response.body().string());
  }
}`;
    }

    case 'csharp_httpclient': {
      let headerLines = '';
      for (const [k, v] of Object.entries(headers)) {
        if (!k.toLowerCase().startsWith('content-')) {
          headerLines += `request.Headers.Add("${k}", "${v}");\n`;
        }
      }
      let contentSnippet = '';
      if (hasBody) {
        contentSnippet = `var content = new StringContent(${JSON.stringify(body)}, null, "${headers['Content-Type'] || 'application/json'}");
request.Content = content;\n`;
      }
      return `using System;
using System.Net.Http;
using System.Threading.Tasks;

class Program
{
    static async Task Main()
    {
        var client = new HttpClient();
        var request = new HttpRequestMessage(HttpMethod.${method.charAt(0) + method.slice(1).toLowerCase()}, "${url}");
        ${headerLines}
        ${contentSnippet}
        var response = await client.SendAsync(request);
        response.EnsureSuccessStatusCode();
        Console.WriteLine(await response.Content.ReadAsStringAsync());
    }
}`;
    }

    case 'dart_http': {
      return `import 'package:http/http.dart' as http;

void main() async {
  var headers = ${JSON.stringify(headers, null, 2)};
  var request = http.Request('${method}', Uri.parse('${url}'));
  ${hasBody ? `request.body = ${JSON.stringify(body)};\n  ` : ''}request.headers.addAll(headers);

  http.StreamedResponse response = await request.send();

  if (response.statusCode == 200) {
    print(await response.stream.bytesToString());
  } else {
    print(response.reasonPhrase);
  }
}`;
    }

    case 'rust_reqwest': {
      let headerChain = '';
      for (const [k, v] of Object.entries(headers)) {
        headerChain += `        .header("${k}", "${v}")\n`;
      }
      return `use reqwest::Client;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let client = Client::new();
    let res = client
        .request(reqwest::Method::from_bytes(b"${method}")?, "${url}")
${headerChain}${hasBody ? `        .body(${JSON.stringify(body)})\n` : ''}        .send()
        .await?;

    let text = res.text().await?;
    println!("{}", text);
    Ok(())
}`;
    }

    default:
      return `# Code snippet for ${lang} not supported`;
  }
}

/**
 * Universal code snippet generator supporting both object options and legacy signatures
 */
export function generateCodeSnippet(
  rawLang: string,
  reqOrOptions: any,
  explicitEnv?: Environment | null
): string {
  let normalizedLang = (rawLang || 'curl').replace(/-/g, '_') as SnippetLanguage;
  if (normalizedLang === ('go_http' as any)) {
    normalizedLang = 'go_native';
  }

  let reqItem: ApiRequestItem;
  let env: Environment | null = explicitEnv ?? null;

  if (reqOrOptions && reqOrOptions.environment !== undefined) {
    env = reqOrOptions.environment;
  }

  reqItem = {
    ...reqOrOptions,
    params: reqOrOptions.params || reqOrOptions.queryParams || [],
  };

  return generateSnippet(normalizedLang, reqItem, env);
}


