import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from 'node:dns';
import { connect as netConnect, isIP, type Socket } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import type { buildConnector } from 'undici';
import type { ResponseTimings } from '@shared/types/domain';

/** Collects phase timestamps for one request (including its redirects). */
export class TimingCollector {
  private readonly start = performance.now();
  private dns?: number;
  private tcp?: number;
  private tls?: number;
  private connectedAt?: number;
  private headersAt?: number;

  /** First connection only: later hops/keep-alive reuse would otherwise overwrite the breakdown. */
  recordConnect(phase: { dns?: number; tcp: number; tls?: number }, at: number): void {
    if (this.connectedAt !== undefined) return;
    this.dns = phase.dns;
    this.tcp = phase.tcp;
    this.tls = phase.tls;
    this.connectedAt = at;
  }

  recordHeaders(): void {
    this.headersAt = performance.now();
  }

  finish(): ResponseTimings {
    const end = performance.now();
    const round = (n: number | undefined) => (n === undefined ? undefined : Math.round(n * 10) / 10);
    const ttfbFrom = this.connectedAt ?? this.start;
    return {
      dns: round(this.dns),
      tcp: round(this.tcp),
      tls: round(this.tls),
      ttfb: round(this.headersAt === undefined ? undefined : this.headersAt - ttfbFrom),
      download: round(this.headersAt === undefined ? undefined : end - this.headersAt),
      total: Math.round(end - this.start),
    };
  }
}

export class ConnectTimeoutError extends Error {
  readonly code = 'UND_ERR_CONNECT_TIMEOUT';
}

/**
 * undici connector built on net/tls directly so DNS, TCP and TLS phases can be timed.
 * Connection reuse within one request (redirects to the same origin) is handled by undici.
 */
export function timedConnector(
  timing: TimingCollector,
  opts: { rejectUnauthorized: boolean; connectTimeoutMs: number },
): buildConnector.connector {
  return (options, callback) => {
    const started = performance.now();
    let dns: number | undefined;
    const lookup = (host: string, lookupOpts: LookupOptions, cb: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void) => {
      const t = performance.now();
      dnsLookup(host, lookupOpts, (err, address, family) => {
        dns = performance.now() - t;
        cb(err, address as string | LookupAddress[], family);
      });
    };
    const host = options.hostname.replace(/^\[|\]$/g, '');
    const port = Number(options.port) || (options.protocol === 'https:' ? 443 : 80);
    let tcpAt: number | undefined;
    let done = false;
    const finish = (err: Error | null, socket: Socket | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket?.removeListener('error', onError);
      if (err) {
        socket?.destroy();
        callback(err, null);
      } else callback(null, socket as Socket);
    };
    const onError = (err: Error) => finish(err, null);

    let socket: Socket;
    if (options.protocol === 'https:') {
      socket = tlsConnect({
        host,
        port,
        lookup: lookup as never,
        servername: options.servername ?? (isIP(host) ? undefined : host),
        rejectUnauthorized: opts.rejectUnauthorized,
        ALPNProtocols: ['http/1.1'],
      });
      socket.once('connect', () => (tcpAt = performance.now()));
      socket.once('secureConnect', () => {
        const now = performance.now();
        const tcpEnd = tcpAt ?? now;
        timing.recordConnect({ dns, tcp: tcpEnd - started - (dns ?? 0), tls: now - tcpEnd }, now);
        finish(null, socket);
      });
    } else {
      socket = netConnect({ host, port, lookup: lookup as never });
      socket.once('connect', () => {
        const now = performance.now();
        timing.recordConnect({ dns, tcp: now - started - (dns ?? 0) }, now);
        finish(null, socket);
      });
    }
    socket.setNoDelay(true);
    socket.on('error', onError);
    const timer = setTimeout(
      () => finish(new ConnectTimeoutError(`Connection to ${host}:${port} timed out`), socket),
      opts.connectTimeoutMs,
    );
  };
}
