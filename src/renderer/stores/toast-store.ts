import { create } from 'zustand';
import { toAppError } from '@shared/types/errors';

export interface Toast {
  id: number;
  message: string;
  kind: 'info' | 'error';
  details?: string;
  action?: { label: string; run(): void };
}

interface ToastState {
  toasts: Toast[];
  show(toast: Omit<Toast, 'id'>, ttlMs?: number): void;
  dismiss(id: number): void;
}

let nextId = 1;

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  show(toast, ttlMs = 5000) {
    const id = nextId++;
    set({ toasts: [...get().toasts, { ...toast, id }] });
    setTimeout(() => get().dismiss(id), ttlMs);
  },
  dismiss(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
}));

/** Shows any thrown value (usually an AppError from window.api) as an error toast. */
export function showError(err: unknown): void {
  const e = toAppError(err);
  useToasts.getState().show({ kind: 'error', message: e.message, details: e.details }, 8000);
}
