import type { FormDataField, HttpMethod, HttpRequest, KeyValue, RequestBody } from '@shared/types/domain';
import { HTTP_METHODS } from '@shared/types/domain';
import { newRequest } from '@shared/utils/new-request';
import { parseQuery } from '@shared/utils/url-params';
import { tokenize } from './tokenizer';

export interface CurlParseResult {
  request: HttpRequest;
  warnings: string[];
}

export class CurlParseError extends Error {
  readonly code = 'VALIDATION_ERROR';
}

/** Options that take a value, by every spelling curl accepts. */
const VALUE_OPTS: Record<string, string> = {
  '-X': 'method', '--request': 'method',
  '-H': 'header', '--header': 'header',
  '-d': 'data', '--data': 'data', '--data-raw': 'data-raw', '--data-ascii': 'data', '--data-binary': 'data-binary',
  '--data-urlencode': 'data-urlencode', '--json': 'json',
  '-F': 'form', '--form': 'form', '--form-string': 'form-string',
  '-u': 'user', '--user': 'user',
  '-A': 'user-agent', '--user-agent': 'user-agent',
  '-e': 'referer', '--referer': 'referer',
  '-b': 'cookie', '--cookie': 'cookie',
  '--url': 'url',
  '-m': 'max-time', '--max-time': 'max-time',
  '--max-redirs': 'max-redirs',
  // Accepted and ignored (value consumed so it is not mistaken for the URL).
  '-o': 'ignore', '--output': 'ignore', '--connect-timeout': 'ignore', '-c': 'ignore', '--cookie-jar': 'ignore',
  '-w': 'ignore', '--write-out': 'ignore', '--retry': 'ignore', '-x': 'proxy', '--proxy': 'proxy',
  '-E': 'cert', '--cert': 'cert', '--key': 'cert', '--cacert': 'cert',
};

const FLAG_OPTS: Record<string, string> = {
  '-G': 'get', '--get': 'get',
  '-I': 'head', '--head': 'head',
  '-L': 'location', '--location': 'location',
  '-k': 'insecure', '--insecure': 'insecure',
  '--compressed': 'ignore', '-s': 'ignore', '--silent': 'ignore', '-S': 'ignore', '--show-error': 'ignore',
  '-v': 'ignore', '--verbose': 'ignore', '-i': 'ignore', '--include': 'ignore', '-f': 'ignore', '--fail': 'ignore',
  '-g': 'ignore', '--globoff': 'ignore', '-N': 'ignore', '--no-buffer': 'ignore', '--http1.1': 'ignore', '--http2': 'ignore',
};

const SHORT_WITH_VALUE = new Set(Object.keys(VALUE_OPTS).filter((k) => /^-\w$/.test(k)).map((k) => k[1]));

/** Expands "-XPOST" and bundles like "-sSL" into separate arguments. */
function expandShort(arg: string): string[] {
  if (!/^-[a-zA-Z]{2,}/.test(arg)) return [arg];
  const out: string[] = [];
  for (let i = 1; i < arg.length; i++) {
    const c = arg[i] as string;
    if (SHORT_WITH_VALUE.has(c)) {
      out.push(`-${c}`);
      if (i + 1 < arg.length) out.push(arg.slice(i + 1));
      break;
    }
    out.push(`-${c}`);
  }
  return out;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
}

const kv = (key: string, value: string): KeyValue => ({ id: crypto.randomUUID(), key, value, description: '', enabled: true });

/** Parses a curl command line into an unsaved request. */
export function parseCurl(command: string): CurlParseResult {
  const args = tokenize(command.trim()).flatMap(expandShort);
  if (!/^curl(\.exe)?$/i.test(args[0] ?? '')) throw new CurlParseError('Not a cURL command (it should start with "curl").');

  const warnings: string[] = [];
  const headers: KeyValue[] = [];
  const data: string[] = [];
  const urlencoded: KeyValue[] = [];
  const form: FormDataField[] = [];
  const urls: string[] = [];
  let method: string | undefined;
  let binaryFile: string | undefined;
  let jsonBody = false;
  let asQuery = false;
  let head = false;
  const req = newRequest();

  for (let i = 1; i < args.length; i++) {
    const arg = args[i] as string;
    const valueOpt = VALUE_OPTS[arg];
    if (valueOpt) {
      const value = args[++i];
      if (value === undefined) {
        warnings.push(`Missing value for ${arg}`);
        break;
      }
      switch (valueOpt) {
        case 'method':
          method = value.toUpperCase();
          break;
        case 'header': {
          const c = value.indexOf(':');
          const semi = value.endsWith(';') && c < 0;
          // "Name;" sends an empty header in curl.
          headers.push(kv((c < 0 ? (semi ? value.slice(0, -1) : value) : value.slice(0, c)).trim(), c < 0 ? '' : value.slice(c + 1).trim()));
          break;
        }
        case 'data':
        case 'data-binary':
          if (value.startsWith('@')) binaryFile = value.slice(1);
          else data.push(valueOpt === 'data' ? value.replace(/[\r\n]/g, '') : value);
          break;
        case 'data-raw':
          data.push(value);
          break;
        case 'json':
          jsonBody = true;
          data.push(value);
          break;
        case 'data-urlencode': {
          const eq = value.indexOf('=');
          if (value.includes('@') && (eq < 0 || value.indexOf('@') < eq)) warnings.push('--data-urlencode reading from a file is not supported');
          else if (eq < 0) urlencoded.push(kv(value, ''));
          else urlencoded.push(kv(safeDecode(value.slice(0, eq)), value.slice(eq + 1)));
          break;
        }
        case 'form':
        case 'form-string': {
          const eq = value.indexOf('=');
          const key = eq < 0 ? value : value.slice(0, eq);
          const raw = eq < 0 ? '' : value.slice(eq + 1);
          if (valueOpt === 'form' && raw.startsWith('@')) {
            const [path = '', ...attrs] = raw.slice(1).split(';');
            const type = attrs.find((a) => a.startsWith('type='))?.slice(5);
            form.push({ ...kv(key, path), kind: 'file', ...(type ? { contentType: type } : {}) });
          } else {
            form.push({ ...kv(key, raw), kind: 'text' });
          }
          break;
        }
        case 'user': {
          const c = value.indexOf(':');
          req.auth = { type: 'basic', username: c < 0 ? value : value.slice(0, c), password: c < 0 ? '' : value.slice(c + 1) };
          break;
        }
        case 'user-agent':
          headers.push(kv('User-Agent', value));
          break;
        case 'referer':
          headers.push(kv('Referer', value));
          break;
        case 'cookie':
          if (value.includes('=')) headers.push(kv('Cookie', value));
          else warnings.push('Cookie files (-b <file>) are not supported');
          break;
        case 'url':
          urls.push(value);
          break;
        case 'max-time':
          if (Number(value) > 0) req.settings.timeoutMs = Math.round(Number(value) * 1000);
          break;
        case 'max-redirs':
          if (Number(value) >= 0) req.settings.maxRedirects = Number(value);
          break;
        case 'proxy':
          warnings.push('Proxy options are ignored (configure a proxy in Settings)');
          break;
        case 'cert':
          warnings.push('Certificate options are ignored (configure certificates in Settings)');
          break;
      }
      continue;
    }
    const flag = FLAG_OPTS[arg];
    if (flag) {
      if (flag === 'get') asQuery = true;
      else if (flag === 'head') head = true;
      else if (flag === 'location') req.settings.followRedirects = true;
      else if (flag === 'insecure') req.settings.verifySsl = false;
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) {
      warnings.push(`Ignored unsupported option ${arg}`);
      continue;
    }
    urls.push(arg);
  }

  const url = urls[0];
  if (!url) throw new CurlParseError('No URL found in the cURL command.');
  if (urls.length > 1) warnings.push('Only the first URL is imported');

  const contentType = headers.find((h) => h.key.toLowerCase() === 'content-type')?.value.toLowerCase() ?? '';
  let finalUrl = url;
  let body: RequestBody = { type: 'none' };

  if (asQuery && (data.length || urlencoded.length)) {
    const extra = [...data, ...urlencoded.map((f) => `${f.key}=${encodeURIComponent(f.value)}`)].join('&');
    finalUrl += (url.includes('?') ? '&' : '?') + extra;
  } else if (form.length) {
    body = { type: 'form-data', fields: form };
  } else if (binaryFile !== undefined) {
    body = { type: 'binary', filePath: binaryFile };
  } else if (urlencoded.length && !data.length) {
    body = { type: 'urlencoded', fields: urlencoded };
  } else if (data.length) {
    const text = data.join('&');
    const looksJson = /^\s*[[{]/.test(text);
    if (jsonBody || contentType.includes('json') || (looksJson && !contentType)) {
      body = { type: 'raw', language: 'json', content: text };
      if (jsonBody && !contentType) headers.push(kv('Content-Type', 'application/json'));
      if (jsonBody && !headers.some((h) => h.key.toLowerCase() === 'accept')) headers.push(kv('Accept', 'application/json'));
    } else if (contentType.includes('xml')) {
      body = { type: 'raw', language: 'xml', content: text };
    } else if ((!contentType || contentType.includes('x-www-form-urlencoded')) && /^[^=&\s]+=[^&]*(&[^=&\s]+=[^&]*)*$/.test(text)) {
      body = {
        type: 'urlencoded',
        fields: [
          ...text.split('&').map((pair) => {
            const eq = pair.indexOf('=');
            return kv(safeDecode(pair.slice(0, eq)), safeDecode(pair.slice(eq + 1)));
          }),
          ...urlencoded,
        ],
      };
    } else {
      body = { type: 'raw', language: 'text', content: text };
    }
  }

  const methodName = head ? 'HEAD' : (method ?? (body.type !== 'none' ? 'POST' : 'GET'));
  if (!(HTTP_METHODS as readonly string[]).includes(methodName)) warnings.push(`HTTP method ${methodName} is not supported; using GET`);
  // urlencoded/form bodies get their Content-Type from the body type; drop a duplicate header.
  const keepHeaders = body.type === 'urlencoded' || body.type === 'form-data' ? headers.filter((h) => h.key.toLowerCase() !== 'content-type') : headers;

  return {
    request: {
      ...req,
      name: nameFromUrl(finalUrl),
      method: ((HTTP_METHODS as readonly string[]).includes(methodName) ? methodName : 'GET') as HttpMethod,
      url: finalUrl,
      params: parseQuery(finalUrl).map((p) => kv(p.key, p.value)),
      headers: keepHeaders,
      body,
    },
    warnings,
  };
}

function nameFromUrl(url: string): string {
  const path = url.replace(/^[a-z]+:\/\//i, '').split(/[?#]/)[0] ?? url;
  return path.length > 60 ? `${path.slice(0, 57)}…` : path || 'Imported cURL';
}
