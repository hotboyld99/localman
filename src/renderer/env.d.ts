/// <reference types="vite/client" />
import type { ElectronAPI } from '@shared/ipc/contract';

declare global {
  interface Window {
    api: ElectronAPI;
  }
}
