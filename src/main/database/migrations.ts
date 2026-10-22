/**
 * Append-only list of schema migrations. Never edit a released migration; add a new one.
 * The applied version is stored in PRAGMA user_version.
 */
export interface Migration {
  version: number;
  name: string;
  sql: string;
}

const kvTable = (name: string, owner: string, ownerTable: string) => `
CREATE TABLE ${name} (
  id          TEXT PRIMARY KEY,
  ${owner}    TEXT NOT NULL REFERENCES ${ownerTable}(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,
  value       TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  enabled     INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_${name}_${owner} ON ${name}(${owner});`;

const variableTable = (name: string, owner?: [column: string, table: string]) => `
CREATE TABLE ${name} (
  id         TEXT PRIMARY KEY,
  ${owner ? `${owner[0]} TEXT NOT NULL REFERENCES ${owner[1]}(id) ON DELETE CASCADE,` : ''}
  key        TEXT NOT NULL,
  value      TEXT NOT NULL DEFAULT '',
  enabled    INTEGER NOT NULL DEFAULT 1,
  is_secret  INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);
${owner ? `CREATE INDEX idx_${name}_${owner[0]} ON ${name}(${owner[0]});` : ''}`;

export const migrations: Migration[] = [
  {
    version: 1,
    name: 'initial schema',
    sql: `
CREATE TABLE collections (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  auth_config TEXT NOT NULL DEFAULT '{"type":"none"}',
  scripts     TEXT NOT NULL DEFAULT '{}',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  deleted_at  INTEGER
);

CREATE TABLE folders (
  id               TEXT PRIMARY KEY,
  collection_id    TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  parent_folder_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  description      TEXT NOT NULL DEFAULT '',
  auth_config      TEXT NOT NULL DEFAULT '{"type":"inherit"}',
  scripts          TEXT NOT NULL DEFAULT '{}',
  sort_order       INTEGER NOT NULL DEFAULT 0,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  deleted_at       INTEGER
);
CREATE INDEX idx_folders_collection ON folders(collection_id);
CREATE INDEX idx_folders_parent ON folders(parent_folder_id);

CREATE TABLE requests (
  id            TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  folder_id     TEXT REFERENCES folders(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  method        TEXT NOT NULL,
  url           TEXT NOT NULL DEFAULT '',
  description   TEXT NOT NULL DEFAULT '',
  auth_type     TEXT NOT NULL DEFAULT 'inherit',
  auth_config   TEXT NOT NULL DEFAULT '{"type":"inherit"}',
  body_type     TEXT NOT NULL DEFAULT 'none',
  body          TEXT NOT NULL DEFAULT '{"type":"none"}',
  scripts       TEXT NOT NULL DEFAULT '{}',
  settings      TEXT NOT NULL DEFAULT '{}',
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  deleted_at    INTEGER
);
CREATE INDEX idx_requests_tree ON requests(collection_id, folder_id, sort_order);
CREATE INDEX idx_requests_name ON requests(name);
CREATE INDEX idx_requests_url ON requests(url);
${kvTable('request_headers', 'request_id', 'requests')}
${kvTable('request_params', 'request_id', 'requests')}

CREATE TABLE environments (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  is_active  INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
${variableTable('environment_variables', ['environment_id', 'environments'])}
${variableTable('collection_variables', ['collection_id', 'collections'])}
${variableTable('global_variables')}

CREATE TABLE history (
  id                TEXT PRIMARY KEY,
  method            TEXT NOT NULL,
  url               TEXT NOT NULL,
  status_code       INTEGER,
  duration_ms       INTEGER,
  request_snapshot  TEXT NOT NULL,
  response_metadata TEXT,
  created_at        INTEGER NOT NULL
);
CREATE INDEX idx_history_created ON history(created_at);

CREATE TABLE tabs (
  id         TEXT PRIMARY KEY,
  request_id TEXT REFERENCES requests(id) ON DELETE SET NULL,
  draft      TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`,
  },
];
