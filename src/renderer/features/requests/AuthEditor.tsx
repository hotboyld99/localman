import type { RequestAuth } from '@shared/types/domain';
import { Field, Select, TextInput, VarInput } from './fields';

const TYPES: { value: RequestAuth['type']; label: string }[] = [
  { value: 'inherit', label: 'Inherit from parent' },
  { value: 'none', label: 'No Auth' },
  { value: 'bearer', label: 'Bearer Token' },
  { value: 'basic', label: 'Basic Auth' },
  { value: 'apikey', label: 'API Key' },
];

function empty(type: RequestAuth['type']): RequestAuth {
  switch (type) {
    case 'bearer':
      return { type, token: '' };
    case 'basic':
      return { type, username: '', password: '' };
    case 'apikey':
      return { type, key: '', value: '', addTo: 'header' };
    default:
      return { type };
  }
}

interface Props {
  auth: RequestAuth;
  onChange(auth: RequestAuth): void;
}

export function AuthEditor({ auth, onChange }: Props) {
  return (
    <div className="flex max-w-xl flex-col gap-3 p-3">
      <Field label="Type">
        <Select aria-label="Auth type" value={auth.type} onChange={(e) => onChange(empty(e.target.value as RequestAuth['type']))}>
          {TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </Select>
      </Field>
      {auth.type === 'inherit' && (
        <p className="text-xs text-muted">Uses the auth configured on the parent folder or collection.</p>
      )}
      {auth.type === 'none' && <p className="text-xs text-muted">This request does not use authorization.</p>}
      {auth.type === 'bearer' && (
        <Field label="Token">
          <VarInput
            aria-label="Bearer token"
            placeholder="{{access_token}}"
            value={auth.token}
            onChange={(token) => onChange({ ...auth, token })}
          />
        </Field>
      )}
      {auth.type === 'basic' && (
        <>
          <Field label="Username">
            <VarInput aria-label="Username" value={auth.username} onChange={(username) => onChange({ ...auth, username })} />
          </Field>
          <Field label="Password">
            <TextInput
              aria-label="Password"
              type="password"
              value={auth.password}
              onChange={(e) => onChange({ ...auth, password: e.target.value })}
            />
          </Field>
        </>
      )}
      {auth.type === 'apikey' && (
        <>
          <Field label="Key">
            <VarInput aria-label="API key name" placeholder="X-API-Key" value={auth.key} onChange={(key) => onChange({ ...auth, key })} />
          </Field>
          <Field label="Value">
            <VarInput aria-label="API key value" value={auth.value} onChange={(value) => onChange({ ...auth, value })} />
          </Field>
          <Field label="Add to">
            <Select
              aria-label="Add API key to"
              value={auth.addTo}
              onChange={(e) => onChange({ ...auth, addTo: e.target.value as 'header' | 'query' })}
            >
              <option value="header">Header</option>
              <option value="query">Query Params</option>
            </Select>
          </Field>
        </>
      )}
    </div>
  );
}
