import { Router } from 'express';
import { authLimiter } from '../../common/middlewares/rate-limit';
import { validate } from '../../common/middlewares/validate';
import { registerCustomerSchema } from '../customers/customer.validation';
import { loginSchema, refreshTokenSchema } from './auth.validation';
import { customerAuthController } from './customer-auth.controller';

/** Mounted at /auth — website customer authentication. */
export const customerAuthRouter = Router();

customerAuthRouter.post(
  '/register',
  authLimiter,
  validate({ body: registerCustomerSchema }),
  customerAuthController.register,
);
customerAuthRouter.post(
  '/login',
  authLimiter,
  validate({ body: loginSchema }),
  customerAuthController.login,
);
customerAuthRouter.post(
  '/refresh',
  authLimiter,
  validate({ body: refreshTokenSchema }),
  customerAuthController.refresh,
);
customerAuthRouter.post(
  '/logout',
  validate({ body: refreshTokenSchema }),
  customerAuthController.logout,
);
