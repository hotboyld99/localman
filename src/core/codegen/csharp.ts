import type { ResolvedHttpRequest } from '@shared/types/domain';
import type { CodeGenerator } from './types';
import { fileName, lit } from './utils';

/** Headers that belong on HttpContent, not on the request (HttpClient enforces this). */
const isContentHeader = (key: string) => /^content-/i.test(key) || /^(expires|last-modified|allow)$/i.test(key);

function build(req: ResolvedHttpRequest, t: string): string {
  const b = req.body;
  const lines: string[] = ['using var client = new HttpClient();', `var request = new HttpRequestMessage(new HttpMethod(${lit.csharp(req.method)}), ${lit.csharp(req.url)});`];
  let content: string | undefined;
  if (b.type === 'raw') content = `new StringContent(${lit.csharp(b.content)})`;
  else if (b.type === 'urlencoded') {
    const pairs = b.fields.map((f) => `${t}new(${lit.csharp(f.key)}, ${lit.csharp(f.value)})`);
    content = `new FormUrlEncodedContent(new List<KeyValuePair<string, string>>\n{\n${pairs.join(',\n')}\n})`;
  } else if (b.type === 'form-data') {
    lines.push('var form = new MultipartFormDataContent();');
    for (const f of b.fields) {
      lines.push(
        f.kind === 'file'
          ? `form.Add(new StreamContent(File.OpenRead(${lit.csharp(f.value)})), ${lit.csharp(f.key)}, ${lit.csharp(fileName(f.value))});`
          : `form.Add(new StringContent(${lit.csharp(f.value)}), ${lit.csharp(f.key)});`,
      );
    }
    content = 'form';
  } else if (b.type === 'binary' && b.filePath) content = `new StreamContent(File.OpenRead(${lit.csharp(b.filePath)}))`;

  if (content) {
    lines.push(`request.Content = ${content};`);
    // Drop StringContent's default "text/plain; charset=utf-8" when a Content-Type is given.
    if (b.type !== 'form-data' && req.headers.some((h) => h.key.toLowerCase() === 'content-type')) lines.push('request.Content.Headers.ContentType = null;');
  }
  for (const h of req.headers) {
    if (isContentHeader(h.key)) {
      if (content && !(b.type === 'form-data' && h.key.toLowerCase() === 'content-type')) {
        lines.push(`request.Content.Headers.TryAddWithoutValidation(${lit.csharp(h.key)}, ${lit.csharp(h.value)});`);
      }
    } else lines.push(`request.Headers.TryAddWithoutValidation(${lit.csharp(h.key)}, ${lit.csharp(h.value)});`);
  }
  lines.push(
    '',
    'var response = await client.SendAsync(request);',
    'Console.WriteLine((int)response.StatusCode);',
    'Console.WriteLine(await response.Content.ReadAsStringAsync());',
  );
  const code = lines.join('\n');
  const usings = ['System', 'System.Net.Http', ...(/\bList</.test(code) ? ['System.Collections.Generic'] : []), ...(/\bFile\./.test(code) ? ['System.IO'] : [])];
  return [...usings.map((u) => `using ${u};`), '', code].join('\n');
}

export const csharpHttpClientGenerator: CodeGenerator = {
  id: 'csharp-httpclient',
  name: 'C# - HttpClient',
  language: 'csharp',
  generate: (req, o) => build(req, o.indent ?? '    '),
};
