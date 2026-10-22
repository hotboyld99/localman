import { app, Menu, type MenuItemConstructorOptions } from 'electron';

/**
 * Minimal application menu. Deliberately has no Cmd/Ctrl+W, +N or +S accelerators:
 * those belong to the renderer (close tab, new request, save).
 */
export function installMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        ...(app.isPackaged ? [] : [{ role: 'reload' as const }, { role: 'toggleDevTools' as const }]),
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, ...(isMac ? [] : [{ role: 'quit' as const }])] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
