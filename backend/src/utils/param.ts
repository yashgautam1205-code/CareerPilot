import type { Request } from 'express';

/** Safely reads a route param as a string (Express 5 types params as string | string[]). */
export function param(req: Request, key: string): string {
  const value = req.params[key];
  return Array.isArray(value) ? (value[0] ?? '') : value;
}