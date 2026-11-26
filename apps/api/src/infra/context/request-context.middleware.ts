import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { requestContext } from './request-context';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

/**
 * First middleware on every request: opens the AsyncLocalStorage context and assigns a request id.
 * Registered in configureApp() (not a Nest module) so it runs before everything else, logging included.
 */
export function requestContextMiddleware(req: Request, res: Response, next: NextFunction) {
  const incoming = req.headers['x-request-id'];
  const requestId =
    typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
  (req as Request & { id: string }).id = requestId;
  res.setHeader('x-request-id', requestId);

  requestContext.run(
    {
      requestId,
      ip: req.ip,
      userAgent: req.headers['user-agent']?.slice(0, 300),
      actorType: 'PUBLIC',
    },
    next,
  );
}
