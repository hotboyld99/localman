import type { ResolvedHttpRequest } from '@shared/types/domain';
import type { CodeGenerator } from './types';
import { headersExcept, lit } from './utils';

function build(req: ResolvedHttpRequest, t: string): string {
  const b = req.body;
  const isForm = b.type === 'form-data';
  const headers = isForm ? headersExcept(req, 'content-type') : req.headers;
  const body: string[] = [
    `var request = http.${isForm ? 'MultipartRequest' : 'Request'}(${lit.dart(req.method)}, Uri.parse(${lit.dart(req.url)}));`,
  ];
  if (headers.length) body.push(`request.headers.addAll({\n${headers.map((h) => `${t}${lit.dart(h.key)}: ${lit.dart(h.value)}`).join(',\n')}\n});`);
  if (b.type === 'raw') body.push(`request.body = ${lit.dart(b.content)};`);
  else if (b.type === 'urlencoded') body.push(`request.bodyFields = {\n${b.fields.map((f) => `${t}${lit.dart(f.key)}: ${lit.dart(f.value)}`).join(',\n')}\n};`);
  else if (b.type === 'form-data') {
    for (const f of b.fields) {
      body.push(
        f.kind === 'file'
          ? `request.files.add(await http.MultipartFile.fromPath(${lit.dart(f.key)}, ${lit.dart(f.value)}));`
          : `request.fields[${lit.dart(f.key)}] = ${lit.dart(f.value)};`,
      );
    }
  } else if (b.type === 'binary' && b.filePath) body.push(`request.bodyBytes = await File(${lit.dart(b.filePath)}).readAsBytes();`);
  body.push('', 'final response = await request.send();', 'print(response.statusCode);', 'print(await response.stream.bytesToString());');
  const indented = body.map((l) => (l ? t + l.replace(/\n/g, `\n${t}`) : l));
  return [
    ...(b.type === 'binary' ? ["import 'dart:io';"] : []),
    "import 'package:http/http.dart' as http;",
    '',
    'Future<void> main() async {',
    ...indented,
    '}',
  ].join('\n');
}

export const dartHttpGenerator: CodeGenerator = {
  id: 'dart-http',
  name: 'Dart - http',
  language: 'dart',
  generate: (req, o) => build(req, o.indent ?? '  '),
};
