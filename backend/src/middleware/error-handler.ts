import { Prisma } from '@prisma/client';
import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/app-error.js';

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: 'Request validation failed.',
      error: {
        code: 'VALIDATION_ERROR',
        details: error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      res.status(409).json({
        success: false,
        message: 'A record with the provided unique value already exists.',
        error: { code: 'CONFLICT' },
      });
      return;
    }
    if (error.code === 'P2003') {
      res.status(400).json({
        success: false,
        message: 'One or more referenced records do not exist.',
        error: { code: 'INVALID_REFERENCE' },
      });
      return;
    }
    if (error.code === 'P2025') {
      res.status(404).json({
        success: false,
        message: 'The requested record was not found.',
        error: { code: 'NOT_FOUND' },
      });
      return;
    }
  }

  if (error instanceof AppError) {
    res.status(error.status).json({
      success: false,
      message: error.message,
      error: { code: error.code },
    });
    return;
  }

  if (error && typeof error === 'object' && 'type' in error && error.type === 'entity.parse.failed') {
    res.status(400).json({
      success: false,
      message: 'Request body contains invalid JSON.',
      error: { code: 'INVALID_JSON' },
    });
    return;
  }

  console.error('Unhandled API error.');
  res.status(500).json({
    success: false,
    message: 'An internal server error occurred.',
    error: { code: 'INTERNAL_SERVER_ERROR' },
  });
};
