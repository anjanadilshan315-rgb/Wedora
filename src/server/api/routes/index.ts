import { Router } from 'express';
import { authenticateCustomer } from '../common/middlewares/authenticate';
import { publicWriteLimiter } from '../common/middlewares/rate-limit';
import { validate } from '../common/middlewares/validate';
import { customerAuthRouter } from '../modules/auth/customer-auth.routes';

import { customerProfileRouter } from '../modules/customers/customer.routes';

import { sampleFilesRouter } from '../modules/guests/guest.routes';
import { healthRouter } from '../modules/health/health.routes';
import { customerInvitationRouter, publicInvitationRouter } from '../modules/invitations/invitation.routes';
import { contactMessageSchema, createContactMessage } from '../modules/messages/message.routes';

import { publicTemplateRouter } from '../modules/templates/template.routes';
import { customerStudioRouter } from '../modules/studios/studio.routes';


export const apiRouter = Router();
apiRouter.use('/health', healthRouter);
// ---- Public -----------------------------------------------------------------
const publicRouter = Router();
publicRouter.use('/templates', publicTemplateRouter);
publicRouter.use('/invitations', publicInvitationRouter);
publicRouter.use('/samples', sampleFilesRouter);
publicRouter.post(
  '/contact',
  publicWriteLimiter,
  validate({ body: contactMessageSchema }),
  createContactMessage,
);
apiRouter.use('/public', publicRouter);

// ---- Website customers --------------------------------------------------------
apiRouter.use('/auth', customerAuthRouter);

const customerRouter = Router();
customerRouter.use(authenticateCustomer);
customerRouter.use('/me', customerProfileRouter);
customerRouter.use('/studios', customerStudioRouter);
customerRouter.use('/invitations', customerInvitationRouter);
apiRouter.use('/customer', customerRouter);

