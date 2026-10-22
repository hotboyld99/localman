import type { ResolvedHttpRequest } from '@shared/types/domain';
import type { CodeGenerator } from './types';
import { fileName, header, headersExcept, lit } from './utils';

/** java.net.http rejects these with IllegalArgumentException; the client sets them itself. */
const JDK_RESTRICTED = ['host', 'content-length', 'connection', 'expect', 'upgrade'];

function javaHttpClient(req: ResolvedHttpRequest, t: string): string {
  const b = req.body;
  const setup: string[] = [];
  let publisher = 'HttpRequest.BodyPublishers.noBody()';
  const skipped = req.headers.filter((h) => JDK_RESTRICTED.includes(h.key.toLowerCase()));
  let headers = headersExcept(req, ...JDK_RESTRICTED);

  if (b.type === 'raw') publisher = `HttpRequest.BodyPublishers.ofString(${lit.java(b.content)})`;
  else if (b.type === 'urlencoded') {
    const pairs = b.fields.map((f) => `encode(${lit.java(f.key)}) + "=" + encode(${lit.java(f.value)})`);
    setup.push(`String form = String.join("&", ${pairs.join(`,\n${t.repeat(3)}`)});`);
    publisher = 'HttpRequest.BodyPublishers.ofString(form)';
  } else if (b.type === 'form-data') {
    // No multipart builder in the JDK: write the parts by hand.
    headers = headers.filter((h) => h.key.toLowerCase() !== 'content-type');
    setup.push('String boundary = "LocalmanBoundary" + System.nanoTime();', 'List<byte[]> parts = new ArrayList<>();');
    for (const f of b.fields) {
      const disposition =
        f.kind === 'file'
          ? `"--" + boundary + "\\r\\nContent-Disposition: form-data; name=\\"" + ${lit.java(f.key)} + "\\"; filename=\\"" + ${lit.java(fileName(f.value))} + "\\"\\r\\nContent-Type: ${f.contentType ?? 'application/octet-stream'}\\r\\n\\r\\n"`
          : `"--" + boundary + "\\r\\nContent-Disposition: form-data; name=\\"" + ${lit.java(f.key)} + "\\"\\r\\n\\r\\n"`;
      setup.push(`parts.add((${disposition}).getBytes(StandardCharsets.UTF_8));`);
      setup.push(
        f.kind === 'file'
          ? `parts.add(Files.readAllBytes(Path.of(${lit.java(f.value)})));`
          : `parts.add(${lit.java(f.value)}.getBytes(StandardCharsets.UTF_8));`,
      );
      setup.push('parts.add("\\r\\n".getBytes(StandardCharsets.UTF_8));');
    }
    setup.push('parts.add(("--" + boundary + "--\\r\\n").getBytes(StandardCharsets.UTF_8));');
    publisher = 'HttpRequest.BodyPublishers.ofByteArrays(parts)';
  } else if (b.type === 'binary' && b.filePath) publisher = `HttpRequest.BodyPublishers.ofFile(Path.of(${lit.java(b.filePath)}))`;

  const builder = [
    'HttpRequest request = HttpRequest.newBuilder()',
    `${t}${t}.uri(URI.create(${lit.java(req.url)}))`,
    ...headers.map((h) => `${t}${t}.header(${lit.java(h.key)}, ${lit.java(h.value)})`),
    ...(b.type === 'form-data' ? [`${t}${t}.header("Content-Type", "multipart/form-data; boundary=" + boundary)`] : []),
    `${t}${t}.method(${lit.java(req.method)}, ${publisher})`,
    `${t}${t}.build();`,
  ];
  const usesUrlEncode = b.type === 'urlencoded';
  const main = [
    ...skipped.map((h) => `// Header "${h.key}" is set by HttpClient itself and cannot be overridden.`),
    'HttpClient client = HttpClient.newHttpClient();',
    ...setup,
    ...builder,
    'HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());',
    'System.out.println(response.statusCode());',
    'System.out.println(response.body());',
  ];
  const classBody = [
    'public class Main {',
    `${t}public static void main(String[] args) throws Exception {`,
    ...main.map((l) => t + t + l),
    `${t}}`,
    ...(usesUrlEncode
      ? ['', `${t}private static String encode(String value) {`, `${t}${t}return URLEncoder.encode(value, StandardCharsets.UTF_8);`, `${t}}`]
      : []),
    '}',
  ].join('\n');
  return [...importsFor(classBody, JAVA_IMPORTS).map((i) => `import ${i};`), '', classBody].join('\n');
}

/** Imports derived from what the generated code actually uses, so they always match. */
function importsFor(code: string, table: [RegExp, string][]): string[] {
  return [...new Set(table.filter(([re]) => re.test(code)).map(([, imp]) => imp))].sort();
}

const JAVA_IMPORTS: [RegExp, string][] = [
  [/\bURI\./, 'java.net.URI'],
  [/\bHttpClient\b/, 'java.net.http.HttpClient'],
  [/\bHttpRequest\b/, 'java.net.http.HttpRequest'],
  [/\bHttpResponse\b/, 'java.net.http.HttpResponse'],
  [/\bURLEncoder\./, 'java.net.URLEncoder'],
  [/\bStandardCharsets\./, 'java.nio.charset.StandardCharsets'],
  [/\bFiles\./, 'java.nio.file.Files'],
  [/\bPath\.of\(/, 'java.nio.file.Path'],
  [/\bArrayList\b/, 'java.util.ArrayList'],
  [/\bList</, 'java.util.List'],
];

/** OkHttp request body expression, shared by Java and Kotlin (syntax differs only slightly). */
function okhttpBody(req: ResolvedHttpRequest, kotlin: boolean, t: string): { setup: string[]; expr: string } {
  const b = req.body;
  const s = kotlin ? lit.kotlin : lit.java;
  const mediaType = (ct: string) => (kotlin ? `${s(ct)}.toMediaType()` : `MediaType.parse(${s(ct)})`);
  const fileBody = (path: string, ct: string) =>
    kotlin ? `File(${s(path)}).asRequestBody(${mediaType(ct)})` : `RequestBody.create(new File(${s(path)}), ${mediaType(ct)})`;
  if (b.type === 'raw') {
    const ct = header(req, 'content-type') ?? 'text/plain';
    return { setup: [], expr: kotlin ? `${s(b.content)}.toRequestBody(${mediaType(ct)})` : `RequestBody.create(${s(b.content)}, ${mediaType(ct)})` };
  }
  if (b.type === 'urlencoded') {
    const adds = b.fields.map((f) => `${t}.add(${s(f.key)}, ${s(f.value)})`);
    return { setup: [], expr: [kotlin ? 'FormBody.Builder()' : 'new FormBody.Builder()', ...adds, `${t}.build()`].join('\n') };
  }
  if (b.type === 'form-data') {
    const parts = b.fields.map((f) =>
      f.kind === 'file'
        ? `${t}.addFormDataPart(${s(f.key)}, ${s(fileName(f.value))}, ${fileBody(f.value, f.contentType ?? 'application/octet-stream')})`
        : `${t}.addFormDataPart(${s(f.key)}, ${s(f.value)})`,
    );
    return {
      setup: [],
      expr: [kotlin ? 'MultipartBody.Builder()' : 'new MultipartBody.Builder()', `${t}.setType(MultipartBody.FORM)`, ...parts, `${t}.build()`].join('\n'),
    };
  }
  if (b.type === 'binary' && b.filePath) return { setup: [], expr: fileBody(b.filePath, header(req, 'content-type') ?? 'application/octet-stream') };
  // OkHttp requires a body for these methods.
  if (['POST', 'PUT', 'PATCH'].includes(req.method)) return { setup: [], expr: kotlin ? '"".toRequestBody(null)' : 'RequestBody.create(new byte[0], null)' };
  return { setup: [], expr: 'null' };
}

function javaOkHttp(req: ResolvedHttpRequest, t: string): string {
  const { expr } = okhttpBody(req, false, t);
  const headers = req.body.type === 'form-data' ? headersExcept(req, 'content-type') : req.headers;
  const lines = [
    'OkHttpClient client = new OkHttpClient();',
    `RequestBody body = ${expr.replace(/\n/g, `\n${t}`)};`,
    'Request request = new Request.Builder()',
    `${t}.url(${lit.java(req.url)})`,
    `${t}.method(${lit.java(req.method)}, body)`,
    ...headers.map((h) => `${t}.addHeader(${lit.java(h.key)}, ${lit.java(h.value)})`),
    `${t}.build();`,
    'try (Response response = client.newCall(request).execute()) {',
    `${t}System.out.println(response.code());`,
    `${t}System.out.println(response.body().string());`,
    '}',
  ];
  const classBody = [
    'public class Main {',
    `${t}public static void main(String[] args) throws Exception {`,
    ...lines.map((l) => t + t + l.replace(/\n/g, `\n${t}${t}`)),
    `${t}}`,
    '}',
  ].join('\n');
  const imports = ['okhttp3.*', ...importsFor(classBody, [[/\bnew File\(/, 'java.io.File']])];
  return [...imports.map((i) => `import ${i};`), '', classBody].join('\n');
}

function kotlinOkHttp(req: ResolvedHttpRequest, t: string): string {
  const { expr } = okhttpBody(req, true, t);
  const headers = req.body.type === 'form-data' ? headersExcept(req, 'content-type') : req.headers;
  const lines = [
    'val client = OkHttpClient()',
    `val body = ${expr.replace(/\n/g, `\n${t}`)}`,
    'val request = Request.Builder()',
    `${t}.url(${lit.kotlin(req.url)})`,
    `${t}.method(${lit.kotlin(req.method)}, body)`,
    ...headers.map((h) => `${t}.addHeader(${lit.kotlin(h.key)}, ${lit.kotlin(h.value)})`),
    `${t}.build()`,
    'client.newCall(request).execute().use { response ->',
    `${t}println(response.code)`,
    `${t}println(response.body?.string())`,
    '}',
  ];
  const fn = ['fun main() {', ...lines.map((l) => t + l.replace(/\n/g, `\n${t}`)), '}'].join('\n');
  const imports = [
    'okhttp3.*',
    ...importsFor(fn, [
      [/\.toMediaType\(\)/, 'okhttp3.MediaType.Companion.toMediaType'],
      [/\.toRequestBody\(/, 'okhttp3.RequestBody.Companion.toRequestBody'],
      [/\.asRequestBody\(/, 'okhttp3.RequestBody.Companion.asRequestBody'],
      [/\bFile\(/, 'java.io.File'],
    ]),
  ];
  return [...imports.map((i) => `import ${i}`), '', fn].join('\n');
}

export const javaHttpClientGenerator: CodeGenerator = {
  id: 'java-httpclient',
  name: 'Java - HttpClient',
  language: 'java',
  generate: (req, o) => javaHttpClient(req, o.indent ?? '    '),
};

export const javaOkHttpGenerator: CodeGenerator = {
  id: 'java-okhttp',
  name: 'Java - OkHttp',
  language: 'java',
  generate: (req, o) => javaOkHttp(req, o.indent ?? '    '),
};

export const kotlinOkHttpGenerator: CodeGenerator = {
  id: 'kotlin-okhttp',
  name: 'Kotlin - OkHttp',
  language: 'kotlin',
  generate: (req, o) => kotlinOkHttp(req, o.indent ?? '    '),
};
