import { type AnySQLiteColumn, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// Must mirror migrations.ts; tests/unit/database.test.ts fails if they drift.

const timestamps = {
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
};

export const collections = sqliteTable('collections', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  authConfig: text('auth_config').notNull().default('{"type":"none"}'),
  scripts: text('scripts').notNull().default('{}'),
  sortOrder: integer('sort_order').notNull().default(0),
  ...timestamps,
  deletedAt: integer('deleted_at'),
});

export const folders = sqliteTable('folders', {
  id: text('id').primaryKey(),
  collectionId: text('collection_id')
    .notNull()
    .references(() => collections.id, { onDelete: 'cascade' }),
  parentFolderId: text('parent_folder_id').references((): AnySQLiteColumn => folders.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  authConfig: text('auth_config').notNull().default('{"type":"inherit"}'),
  scripts: text('scripts').notNull().default('{}'),
  sortOrder: integer('sort_order').notNull().default(0),
  ...timestamps,
  deletedAt: integer('deleted_at'),
});

export const requests = sqliteTable('requests', {
  id: text('id').primaryKey(),
  collectionId: text('collection_id')
    .notNull()
    .references(() => collections.id, { onDelete: 'cascade' }),
  folderId: text('folder_id').references(() => folders.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  method: text('method').notNull(),
  url: text('url').notNull().default(''),
  description: text('description').notNull().default(''),
  authType: text('auth_type').notNull().default('inherit'),
  authConfig: text('auth_config').notNull().default('{"type":"inherit"}'),
  bodyType: text('body_type').notNull().default('none'),
  body: text('body').notNull().default('{"type":"none"}'),
  scripts: text('scripts').notNull().default('{}'),
  settings: text('settings').notNull().default('{}'),
  sortOrder: integer('sort_order').notNull().default(0),
  ...timestamps,
  deletedAt: integer('deleted_at'),
});

const keyValueColumns = {
  id: text('id').primaryKey(),
  key: text('key').notNull(),
  value: text('value').notNull().default(''),
  description: text('description').notNull().default(''),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
};

export const requestHeaders = sqliteTable('request_headers', {
  ...keyValueColumns,
  requestId: text('request_id')
    .notNull()
    .references(() => requests.id, { onDelete: 'cascade' }),
});

export const requestParams = sqliteTable('request_params', {
  ...keyValueColumns,
  requestId: text('request_id')
    .notNull()
    .references(() => requests.id, { onDelete: 'cascade' }),
});

export const environments = sqliteTable('environments', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  ...timestamps,
});

const variableColumns = {
  id: text('id').primaryKey(),
  key: text('key').notNull(),
  value: text('value').notNull().default(''),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  isSecret: integer('is_secret', { mode: 'boolean' }).notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
};

export const environmentVariables = sqliteTable('environment_variables', {
  ...variableColumns,
  environmentId: text('environment_id')
    .notNull()
    .references(() => environments.id, { onDelete: 'cascade' }),
});

export const collectionVariables = sqliteTable('collection_variables', {
  ...variableColumns,
  collectionId: text('collection_id')
    .notNull()
    .references(() => collections.id, { onDelete: 'cascade' }),
});

export const globalVariables = sqliteTable('global_variables', variableColumns);

export const history = sqliteTable('history', {
  id: text('id').primaryKey(),
  method: text('method').notNull(),
  url: text('url').notNull(),
  statusCode: integer('status_code'),
  durationMs: integer('duration_ms'),
  requestSnapshot: text('request_snapshot').notNull(),
  responseMetadata: text('response_metadata'),
  createdAt: integer('created_at').notNull(),
});

export const tabs = sqliteTable('tabs', {
  id: text('id').primaryKey(),
  requestId: text('request_id').references(() => requests.id, { onDelete: 'set null' }),
  draft: text('draft'),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(false),
});

export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
