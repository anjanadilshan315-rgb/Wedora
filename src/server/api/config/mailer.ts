import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import type { Socket } from 'node:net';
import { env, isProduction, isSmtpConfigured } from './env';
import { logger } from './logger';
import { connectSmtpIpv4 } from './smtp-socket';

function createTransport(): Transporter {
  if (isSmtpConfigured) {
    return nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      pool: true,
      maxConnections: env.EMAIL_SEND_CONCURRENCY,
      connectionTimeout: env.SMTP_CONNECTION_TIMEOUT_MS,
      greetingTimeout: env.SMTP_GREETING_TIMEOUT_MS,
      socketTimeout: env.SMTP_SOCKET_TIMEOUT_MS,
      dnsTimeout: env.SMTP_CONNECTION_TIMEOUT_MS,
      tls: { servername: env.SMTP_HOST },
      getSocket: env.SMTP_IPV4_ONLY
        ? (
            _options: unknown,
            callback: (error: Error | null, result?: { connection: Socket }) => void,
          ) => {
            void connectSmtpIpv4(env.SMTP_HOST!, env.SMTP_PORT, env.SMTP_CONNECTION_TIMEOUT_MS)
              .then((connection) => callback(null, { connection }))
              .catch((error: Error) => callback(error));
          }
        : undefined,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    });
  }

  if (isProduction) {
    logger.warn('SMTP_HOST is not set — e-mails will NOT be delivered.');
  } else {
    logger.info('SMTP_HOST is not set — e-mails are logged instead of sent (development mode).');
  }
  // jsonTransport builds the message without sending it.
  return nodemailer.createTransport({ jsonTransport: true });
}

export const mailer = createTransport();

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export async function sendMail(message: MailMessage): Promise<void> {
  const info = await mailer.sendMail({ from: env.MAIL_FROM, ...message });
  if (!isSmtpConfigured) {
    logger.debug(
      { to: message.to, subject: message.subject, messageId: info.messageId },
      'E-mail (not sent: SMTP not configured)',
    );
  }
}

export async function verifySmtp(): Promise<void> {
  if (isSmtpConfigured) await mailer.verify();
}

export function closeMailer(): void {
  mailer.close();
}
