import type { ResolvedHttpRequest } from '@shared/types/domain';
import type { CodeGenerator } from './types';
import { fileName, headersExcept, lit } from './utils';

function build(req: ResolvedHttpRequest): string {
  const b = req.body;
  const headers = b.type === 'form-data' ? headersExcept(req, 'content-type') : req.headers;
  const lines = [
    'import Foundation',
    '#if canImport(FoundationNetworking)',
    'import FoundationNetworking',
    '#endif',
    '',
    `var request = URLRequest(url: URL(string: ${lit.swift(req.url)})!)`,
    `request.httpMethod = ${lit.swift(req.method)}`,
    ...headers.map((h) => `request.addValue(${lit.swift(h.value)}, forHTTPHeaderField: ${lit.swift(h.key)})`),
  ];
  if (b.type === 'raw') lines.push(`request.httpBody = ${lit.swift(b.content)}.data(using: .utf8)`);
  else if (b.type === 'urlencoded') {
    lines.push('var components = URLComponents()');
    lines.push(`components.queryItems = [\n${b.fields.map((f) => `    URLQueryItem(name: ${lit.swift(f.key)}, value: ${lit.swift(f.value)})`).join(',\n')}\n]`);
    lines.push('request.httpBody = components.percentEncodedQuery?.data(using: .utf8)');
  } else if (b.type === 'form-data') {
    lines.push('let boundary = "Boundary-\\(UUID().uuidString)"', 'var body = Data()');
    for (const f of b.fields) {
      lines.push('body.append("--\\(boundary)\\r\\n".data(using: .utf8)!)');
      if (f.kind === 'file') {
        lines.push(
          `body.append("Content-Disposition: form-data; name=\\"\\(${lit.swift(f.key)})\\"; filename=\\"\\(${lit.swift(fileName(f.value))})\\"\\r\\n\\r\\n".data(using: .utf8)!)`,
          `body.append(try Data(contentsOf: URL(fileURLWithPath: ${lit.swift(f.value)})))`,
        );
      } else {
        lines.push(
          `body.append("Content-Disposition: form-data; name=\\"\\(${lit.swift(f.key)})\\"\\r\\n\\r\\n".data(using: .utf8)!)`,
          `body.append(${lit.swift(f.value)}.data(using: .utf8)!)`,
        );
      }
      lines.push('body.append("\\r\\n".data(using: .utf8)!)');
    }
    lines.push(
      'body.append("--\\(boundary)--\\r\\n".data(using: .utf8)!)',
      'request.setValue("multipart/form-data; boundary=\\(boundary)", forHTTPHeaderField: "Content-Type")',
      'request.httpBody = body',
    );
  } else if (b.type === 'binary' && b.filePath) lines.push(`request.httpBody = try Data(contentsOf: URL(fileURLWithPath: ${lit.swift(b.filePath)}))`);
  lines.push(
    '',
    'let (data, response) = try await URLSession.shared.data(for: request)',
    'print((response as! HTTPURLResponse).statusCode)',
    'print(String(decoding: data, as: UTF8.self))',
  );
  return lines.join('\n');
}

export const swiftUrlSessionGenerator: CodeGenerator = {
  id: 'swift-urlsession',
  name: 'Swift - URLSession',
  language: 'swift',
  generate: (req) => build(req),
};
