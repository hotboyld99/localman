import type { HttpRequest } from '@shared/types/domain';
import { showError, useToasts } from '../../stores/toast-store';

export type CurlShell = 'curl' | 'curl-powershell' | 'curl-cmd';

const LABEL: Record<CurlShell, string> = { curl: 'cURL', 'curl-powershell': 'cURL (PowerShell)', 'curl-cmd': 'cURL (CMD)' };

/** Generates a runnable command (variables resolved) and copies it. */
export async function copyAsCurl(request: HttpRequest, shell: CurlShell = 'curl'): Promise<void> {
  try {
    const code = await window.api.codegen.generate(request, shell, { resolveVariables: true });
    await window.api.clipboard.writeText(code);
    useToasts.getState().show({ kind: 'info', message: `Copied as ${LABEL[shell]}` }, 2000);
  } catch (err) {
    showError(err);
  }
}

/** Context menu entries; the platform's native shell first. */
export function copyAsCurlItems(load: () => Promise<HttpRequest>) {
  const isWindows = navigator.userAgent.includes('Windows');
  const order: CurlShell[] = isWindows ? ['curl-cmd', 'curl-powershell', 'curl'] : ['curl', 'curl-powershell', 'curl-cmd'];
  return order.map((shell, i) => ({
    label: i === 0 ? 'Copy as cURL' : `Copy as ${LABEL[shell]}`,
    onSelect: () => void load().then((r) => copyAsCurl(r, shell), showError),
  }));
}
