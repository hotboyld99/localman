import { HTTP_METHODS, type HttpMethod, type HttpRequest } from '@shared/types/domain';
import { parseCurl } from '@core/curl/parser';
import { mergeParams, parseQuery } from '@shared/utils/url-params';
import { showError, useToasts } from '../../stores/toast-store';
import { useCodeDialog } from '../codegen/CodeDialog';
import { VariableInput } from '../environments/VariableInput';
import { shortcut } from '../../app/platform';

interface Props {
  request: HttpRequest;
  onChange(update: (r: HttpRequest) => HttpRequest): void;
  sending: boolean;
  onSend(): void;
  onCancel(): void;
}

export function UrlBar({ request, onChange, sending, onSend, onCancel }: Props) {
  return (
    <form
      className="flex items-stretch gap-2 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!sending) onSend();
      }}
    >
      <div className="flex min-w-0 flex-1 overflow-hidden rounded border border-border bg-bg focus-within:border-accent">
        <select
          aria-label="HTTP method"
          value={request.method}
          onChange={(e) => {
            const method = e.target.value as HttpMethod;
            onChange((r) => ({ ...r, method }));
          }}
          className="border-r border-border bg-elevated px-2 font-mono text-xs font-semibold outline-none"
        >
          {HTTP_METHODS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <VariableInput
          aria-label="URL"
          spellCheck={false}
          placeholder="https://api.example.com/users/{{user_id}}"
          value={request.url}
          onChange={(url) => {
            // URL edits are parsed back into the Params table.
            onChange((r) => ({ ...r, url, params: mergeParams(r.params, parseQuery(url), () => crypto.randomUUID()) }));
          }}
          onPaste={(e) => {
            // Pasting a cURL command fills the whole request, like Postman.
            const text = e.clipboardData.getData('text');
            if (!/^\s*curl(\.exe)?\s/i.test(text)) return;
            e.preventDefault();
            try {
              const { request: parsed, warnings } = parseCurl(text);
              onChange((r) => ({
                ...r,
                method: parsed.method,
                url: parsed.url,
                params: parsed.params,
                headers: parsed.headers,
                auth: parsed.auth.type === 'inherit' ? r.auth : parsed.auth,
                body: parsed.body,
                settings: { ...r.settings, ...parsed.settings },
              }));
              useToasts.getState().show({ kind: 'info', message: `Imported cURL command${warnings.length ? ` (${warnings.join('; ')})` : ''}` });
            } catch (err) {
              showError(err);
            }
          }}
          wrapperClassName="flex-1"
          className="bg-transparent px-3 py-2 font-mono text-[13px] outline-none select-text"
        />
      </div>
      <button
        type="button"
        title="Generate Code"
        aria-label="Generate Code"
        onClick={() => useCodeDialog.getState().open(request)}
        className="rounded border border-border px-2.5 font-mono text-xs text-muted hover:bg-elevated hover:text-text"
      >
        {'</>'}
      </button>
      {/* Distinct keys: reusing one DOM button would let the Cancel click submit the form once it turns into Send. */}
      {sending ? (
        <button key="cancel" type="button" onClick={onCancel} className="w-24 rounded border border-border text-xs font-medium hover:bg-elevated">
          Cancel
        </button>
      ) : (
        <button
          key="send"
          type="submit"
          title={`Send (${shortcut('↵')})`}
          className="w-24 rounded bg-accent text-xs font-semibold text-accent-fg hover:brightness-110"
        >
          Send
        </button>
      )}
    </form>
  );
}
