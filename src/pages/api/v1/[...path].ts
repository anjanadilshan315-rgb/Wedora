import type { NextApiRequest, NextApiResponse } from 'next';
import { createApp } from '@/server/api/app';

const app = createApp();

// Preserve streaming bodies for JSON, multipart uploads and Excel imports.
export const config = { api: { bodyParser: false, externalResolver: true, responseLimit: false } };

export default function handler(req: NextApiRequest, res: NextApiResponse) {
  // Express owns query parsing; Next.js adds a read-only query helper.
  delete (req as Partial<NextApiRequest>).query;
  return app(req, res);
}
