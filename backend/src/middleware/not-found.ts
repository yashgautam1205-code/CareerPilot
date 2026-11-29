import type { RequestHandler } from 'express';

export const notFound: RequestHandler = (req, res) => {
  res.status(404).json({
    success: false,
    message: 'The requested API route was not found.',
    error: {
      code: 'NOT_FOUND',
      path: req.originalUrl,
    },
  });
};
