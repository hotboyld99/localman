/**
 * Loose shapes of Postman Collection v2.0/v2.1 and environment files.
 * Everything is optional: real-world exports are inconsistent, the parser must never crash.
 */
export type PmDescription = string | { content?: string; type?: string; version?: unknown } | null;

export interface PmKeyValue {
  key?: string | null;
  value?: unknown;
  disabled?: boolean;
  description?: PmDescription;
  type?: string;
}

export interface PmFormParam extends PmKeyValue {
  src?: string | string[] | null;
  contentType?: string;
}

export interface PmUrl {
  raw?: string;
  protocol?: string;
  host?: string | string[];
  port?: string;
  path?: string | string[];
  query?: PmKeyValue[] | null;
  hash?: string;
  variable?: PmKeyValue[];
}

/** v2.1: `{ type, bearer: [{key, value}] }`; v2.0: `{ type, bearer: { token } }`. */
export interface PmAuth {
  type?: string;
  [type: string]: unknown;
}

export interface PmBody {
  mode?: string;
  raw?: string;
  urlencoded?: PmKeyValue[];
  formdata?: PmFormParam[];
  file?: { src?: string | null; content?: string };
  graphql?: { query?: string; variables?: string | object };
  options?: { raw?: { language?: string } };
  disabled?: boolean;
}

export interface PmRequest {
  method?: string;
  url?: string | PmUrl;
  header?: PmKeyValue[] | string;
  body?: PmBody | null;
  auth?: PmAuth | null;
  description?: PmDescription;
  proxy?: unknown;
  certificate?: unknown;
}

export interface PmEvent {
  listen?: string;
  script?: { exec?: string | string[]; type?: string; src?: unknown };
  disabled?: boolean;
}

export interface PmItem {
  name?: string;
  description?: PmDescription;
  item?: PmItem[];
  request?: PmRequest | string;
  response?: unknown[];
  event?: PmEvent[];
  auth?: PmAuth | null;
  variable?: PmKeyValue[];
  protocolProfileBehavior?: unknown;
}

export interface PmCollection {
  info?: { name?: string; description?: PmDescription; schema?: string; _postman_id?: string };
  item?: PmItem[];
  event?: PmEvent[];
  auth?: PmAuth | null;
  variable?: PmKeyValue[];
  protocolProfileBehavior?: unknown;
}

export interface PmEnvironment {
  name?: string;
  values?: (PmKeyValue & { enabled?: boolean })[];
  _postman_variable_scope?: string;
}
