import { ipcMain } from 'electron';
import type { IpcArgs, IpcChannel, IpcEnvelope, IpcResult } from '@shared/ipc/contract';
import { toAppError } from '@shared/types/errors';
import { logger } from '../services/logger';

// Channels whose result is `undefined` may use handlers returning void.
// eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- void is the intended handler return here
type HandlerResult<C extends IpcChannel> = IpcResult<C> extends undefined ? void : IpcResult<C>;
type Handler<C extends IpcChannel> = (...args: IpcArgs<C>) => HandlerResult<C> | Promise<HandlerResult<C>>;

/** Registers a typed handler. Errors are wrapped in an envelope so the renderer gets an AppError, not a stack trace. */
export function handle<C extends IpcChannel>(channel: C, handler: Handler<C>): void {
  ipcMain.handle(channel, async (_event, ...args): Promise<IpcEnvelope<IpcResult<C>>> => {
    try {
      return { ok: true, data: (await handler(...(args as IpcArgs<C>))) as IpcResult<C> };
    } catch (err) {
      const error = toAppError(err);
      logger.error(`IPC ${channel} failed: ${error.code} ${error.details ?? error.message}`);
      return { ok: false, error };
    }
  });
}
