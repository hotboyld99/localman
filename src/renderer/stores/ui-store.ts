import { create } from 'zustand';
import type { UiLayout } from '@shared/ipc/contract';

type UiState = Pick<UiLayout, 'sidebarWidth' | 'sidebarSection' | 'requestPaneRatio'> & {
  set(patch: Partial<UiState>): void;
};

export const useUi = create<UiState>((set) => ({
  sidebarWidth: 280,
  sidebarSection: 'collections',
  requestPaneRatio: 0.5,
  set: (patch) => set(patch),
}));
