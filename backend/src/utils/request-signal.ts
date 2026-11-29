import type { Request, Response } from 'express';

export function requestAbortSignal(req: Request, res: Response): AbortSignal {
  const controller = new AbortController();
  const abort = () => controller.abort();

  if (req.aborted || (res.destroyed && !res.writableEnded)) {
    abort();
    return controller.signal;
  }

  req.once('aborted', abort);
  res.once('close', () => {
    if (!res.writableEnded) abort();
  });

  return controller.signal;
}
