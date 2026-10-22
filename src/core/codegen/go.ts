import type { ResolvedHttpRequest } from '@shared/types/domain';
import type { CodeGenerator } from './types';
import { fileName, headersExcept, lit } from './utils';

/** Raw string literal when possible (readable multi-line JSON), else an interpreted one. */
const goString = (s: string) => (!s.includes('`') && !s.includes('\r') ? `\`${s}\`` : lit.go(s));

function build(req: ResolvedHttpRequest, t: string): string {
  const b = req.body;
  // Go refuses unused imports, so collect exactly what the body code needs.
  const imports = new Set(['fmt', 'io', 'net/http']);
  const setup: string[] = [];
  let bodyExpr = 'nil';
  let contentType: string | undefined;
  const fail = (v: string) => [`if ${v} != nil {`, `${t}panic(${v})`, '}'];
  /** `if err := <call>; err != nil { panic(err) }` */
  const check = (call: string) => [`if err := ${call}; err != nil {`, `${t}panic(err)`, '}'];

  if (b.type === 'raw') {
    imports.add('strings');
    bodyExpr = `strings.NewReader(${goString(b.content)})`;
  } else if (b.type === 'urlencoded') {
    imports.add('strings');
    imports.add('net/url');
    setup.push('form := url.Values{}', ...b.fields.map((f) => `form.Add(${lit.go(f.key)}, ${lit.go(f.value)})`), '');
    bodyExpr = 'strings.NewReader(form.Encode())';
  } else if (b.type === 'form-data') {
    imports.add('bytes');
    imports.add('mime/multipart');
    setup.push('payload := &bytes.Buffer{}', 'writer := multipart.NewWriter(payload)');
    for (const f of b.fields) {
      if (f.kind === 'text') {
        setup.push(...check(`writer.WriteField(${lit.go(f.key)}, ${lit.go(f.value)})`));
      } else {
        imports.add('os');
        setup.push(
          '{',
          `${t}file, err := os.Open(${lit.go(f.value)})`,
          ...fail('err').map((l) => t + l),
          `${t}defer file.Close()`,
          `${t}part, err := writer.CreateFormFile(${lit.go(f.key)}, ${lit.go(fileName(f.value))})`,
          ...fail('err').map((l) => t + l),
          `${t}if _, err := io.Copy(part, file); err != nil {`,
          `${t}${t}panic(err)`,
          `${t}}`,
          '}',
        );
      }
    }
    setup.push(...check('writer.Close()'), '');
    bodyExpr = 'payload';
    contentType = 'writer.FormDataContentType()';
  } else if (b.type === 'binary' && b.filePath) {
    imports.add('os');
    setup.push(`payload, err := os.Open(${lit.go(b.filePath)})`, ...fail('err'), 'defer payload.Close()', '');
    bodyExpr = 'payload';
  }

  const headers = b.type === 'form-data' ? headersExcept(req, 'content-type') : req.headers;
  const body = [
    `endpoint := ${lit.go(req.url)}`,
    '',
    ...setup,
    `req, err := http.NewRequest(${lit.go(req.method)}, endpoint, ${bodyExpr})`,
    ...fail('err'),
    ...headers.map((h) => `req.Header.Add(${lit.go(h.key)}, ${lit.go(h.value)})`),
    ...(contentType ? [`req.Header.Set("Content-Type", ${contentType})`] : []),
    '',
    'res, err := http.DefaultClient.Do(req)',
    ...fail('err'),
    'defer res.Body.Close()',
    '',
    'body, err := io.ReadAll(res.Body)',
    ...fail('err'),
    '',
    'fmt.Println(res.StatusCode)',
    'fmt.Println(string(body))',
  ];
  return [
    'package main',
    '',
    'import (',
    ...[...imports].sort().map((i) => `${t}"${i}"`),
    ')',
    '',
    'func main() {',
    ...body.map((l) => (l ? t + l : l)),
    '}',
  ].join('\n');
}

export const goHttpGenerator: CodeGenerator = {
  id: 'go-http',
  name: 'Go - net/http',
  language: 'go',
  generate: (req, o) => build(req, o.indent ?? '\t'),
};
