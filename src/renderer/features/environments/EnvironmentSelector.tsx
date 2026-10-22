import { activeEnvironment, useEnvironments } from '../../stores/environment-store';
import { useEnvironmentDialog } from './EnvironmentsDialog';

/** Toolbar dropdown for the active environment, plus a shortcut to edit it. */
export function EnvironmentSelector() {
  const environments = useEnvironments((s) => s.environments);
  const active = useEnvironments(activeEnvironment);
  const setActive = useEnvironments((s) => s.setActive);
  return (
    <div className="flex items-center gap-1">
      <select
        aria-label="Active environment"
        value={active?.id ?? ''}
        onChange={(e) => void setActive(e.target.value || null)}
        className="max-w-48 rounded border border-border bg-bg px-2 py-1 text-xs outline-none focus:border-accent"
      >
        <option value="">No Environment</option>
        {environments.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </select>
      <button
        title="Manage environments"
        aria-label="Manage environments"
        onClick={() => useEnvironmentDialog.getState().open(active?.id ?? 'globals')}
        className="rounded px-1.5 py-1 text-xs text-muted hover:bg-elevated hover:text-text"
      >
        Manage
      </button>
    </div>
  );
}
