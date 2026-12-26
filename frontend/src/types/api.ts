/** Shared API primitives. */

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface PaginationParams {
  page?: number;
  page_size?: number;
}

export interface HealthResponse {
  status: string;
  app: string;
  version: string;
  database: string;
}

export type QueryValue = string | number | boolean | null | undefined;
