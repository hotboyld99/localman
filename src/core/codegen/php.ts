import type { ResolvedHttpRequest } from '@shared/types/domain';
import type { CodeGenerator } from './types';
import { fileName, headersExcept, indentLines, jsonBody, lit, phpLiteral } from './utils';

const kvArray = (pairs: { key: string; value: string }[], ind: string, depth = 0) =>
  `[\n${pairs.map((p) => `${ind.repeat(depth + 1)}${lit.php(p.key)} => ${lit.php(p.value)}`).join(',\n')}\n${ind.repeat(depth)}]`;

function curlCode(req: ResolvedHttpRequest, ind: string): string {
  const b = req.body;
  const opts: string[] = [
    `CURLOPT_URL => ${lit.php(req.url)}`,
    'CURLOPT_RETURNTRANSFER => true',
    req.method === 'HEAD' ? 'CURLOPT_NOBODY => true' : `CURLOPT_CUSTOMREQUEST => ${lit.php(req.method)}`,
  ];
  // cURL builds the multipart Content-Type (with boundary) itself.
  const headers = b.type === 'form-data' ? headersExcept(req, 'content-type') : req.headers;
  if (headers.length) {
    opts.push(`CURLOPT_HTTPHEADER => [\n${headers.map((h) => `${ind.repeat(2)}${lit.php(`${h.key}: ${h.value}`)}`).join(',\n')}\n${ind}]`);
  }
  const parsed = jsonBody(req);
  if (parsed) opts.push(`CURLOPT_POSTFIELDS => json_encode(${indentLines(phpLiteral(parsed.value, ind), ind)})`);
  else if (b.type === 'raw') opts.push(`CURLOPT_POSTFIELDS => ${lit.php(b.content)}`);
  else if (b.type === 'urlencoded') opts.push(`CURLOPT_POSTFIELDS => http_build_query(${kvArray(b.fields, ind, 1)})`);
  else if (b.type === 'form-data') {
    const fields = b.fields.map((f) =>
      f.kind === 'file'
        ? `${ind.repeat(2)}${lit.php(f.key)} => new CURLFile(${lit.php(f.value)}${f.contentType ? `, ${lit.php(f.contentType)}` : ''})`
        : `${ind.repeat(2)}${lit.php(f.key)} => ${lit.php(f.value)}`,
    );
    opts.push(`CURLOPT_POSTFIELDS => [\n${fields.join(',\n')}\n${ind}]`);
  } else if (b.type === 'binary' && b.filePath) opts.push(`CURLOPT_POSTFIELDS => file_get_contents(${lit.php(b.filePath)})`);

  return [
    '<?php',
    '',
    '$ch = curl_init();',
    '',
    'curl_setopt_array($ch, [',
    opts.map((o) => ind + o).join(',\n'),
    ']);',
    '',
    '$response = curl_exec($ch);',
    '',
    'curl_close($ch);',
    '',
    'echo $response;',
  ].join('\n');
}

function guzzleCode(req: ResolvedHttpRequest, ind: string): string {
  const b = req.body;
  const opts: string[] = [];
  const headers = b.type === 'form-data' ? headersExcept(req, 'content-type') : req.headers;
  if (headers.length) opts.push(`'headers' => ${kvArray(headers, ind, 1)}`);
  const parsed = jsonBody(req);
  if (parsed) opts.push(`'json' => ${indentLines(phpLiteral(parsed.value, ind), ind)}`);
  else if (b.type === 'raw') opts.push(`'body' => ${lit.php(b.content)}`);
  else if (b.type === 'urlencoded') opts.push(`'form_params' => ${kvArray(b.fields, ind, 1)}`);
  else if (b.type === 'form-data') {
    const parts = b.fields.map((f) => {
      const p = ind.repeat(2);
      const q = ind.repeat(3);
      return f.kind === 'file'
        ? `${p}[\n${q}'name' => ${lit.php(f.key)},\n${q}'contents' => fopen(${lit.php(f.value)}, 'r'),\n${q}'filename' => ${lit.php(fileName(f.value))}\n${p}]`
        : `${p}[\n${q}'name' => ${lit.php(f.key)},\n${q}'contents' => ${lit.php(f.value)}\n${p}]`;
    });
    opts.push(`'multipart' => [\n${parts.join(',\n')}\n${ind}]`);
  } else if (b.type === 'binary' && b.filePath) opts.push(`'body' => fopen(${lit.php(b.filePath)}, 'r')`);

  return [
    '<?php',
    '',
    "require 'vendor/autoload.php';",
    '',
    '$client = new GuzzleHttp\\Client();',
    '',
    `$response = $client->request(${lit.php(req.method)}, ${lit.php(req.url)}${opts.length ? `, [\n${opts.map((o) => ind + o).join(',\n')}\n]` : ''});`,
    '',
    'echo $response->getStatusCode() . PHP_EOL;',
    'echo $response->getBody();',
  ].join('\n');
}

export const phpCurlGenerator: CodeGenerator = {
  id: 'php-curl',
  name: 'PHP - cURL',
  language: 'php',
  generate: (req, o) => curlCode(req, o.indent ?? '    '),
};

export const phpGuzzleGenerator: CodeGenerator = {
  id: 'php-guzzle',
  name: 'PHP - Guzzle',
  language: 'php',
  generate: (req, o) => guzzleCode(req, o.indent ?? '    '),
};
