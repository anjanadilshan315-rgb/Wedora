import { createConnection } from 'node:net';
import type { Socket } from 'node:net';

/** Avoid unreachable IPv6 routes while retaining hostname verification for TLS. */
export function connectSmtpIpv4(host: string, port: number, timeout: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port, family: 4 });
    const timer = setTimeout(() => {
      socket.destroy(
        Object.assign(new Error('SMTP connection timed out. Check outbound SMTP access.'), {
          code: 'ETIMEDOUT',
          command: 'CONN',
        }),
      );
    }, timeout);
    socket.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.setKeepAlive(true);
      resolve(socket);
    });
  });
}
