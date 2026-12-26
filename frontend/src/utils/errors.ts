/** Turn unknown thrown values into safe, human-readable error descriptions. */

import { ApiError, isApiError } from '../api/client';

export interface ErrorDescription {
  title: string;
  message: string;
  code: string | null;
  status: number | null;
  retryAfter: number | null;
}

function titleForStatus(status: number): string {
  switch (status) {
    case 0:
      return 'Connection problem';
    case 400:
      return 'Bad request';
    case 401:
      return 'Sign-in required';
    case 403:
      return 'Not permitted';
    case 404:
      return 'Not found';
    case 409:
      return 'Action conflicts with current state';
    case 413:
      return 'Request too large';
    case 422:
      return 'Check the submitted values';
    case 429:
      return 'Too many requests';
    default:
      return status >= 500 ? 'Server error' : 'Request failed';
  }
}

/** Build a display description. Uses only the structured server message, never raw stack traces. */
export function describeError(error: unknown): ErrorDescription {
  if (isApiError(error)) {
    let message = error.message;
    if (error.status === 429 && error.retryAfter !== null) {
      message = `${error.message} Try again in ${error.retryAfter} second${error.retryAfter === 1 ? '' : 's'}.`;
    }
    return {
      title: titleForStatus(error.status),
      message,
      code: error.code,
      status: error.status,
      retryAfter: error.retryAfter,
    };
  }
  if (error instanceof Error && error.message) {
    return {
      title: 'Something went wrong',
      message: error.message,
      code: null,
      status: null,
      retryAfter: null,
    };
  }
  return {
    title: 'Something went wrong',
    message: 'An unexpected error occurred. Please try again.',
    code: null,
    status: null,
    retryAfter: null,
  };
}

/** Short message for toasts and inline fields. */
export function errorMessage(error: unknown): string {
  return describeError(error).message;
}

export function errorCode(error: unknown): string | null {
  return error instanceof ApiError ? error.code : null;
}

export { ApiError, isApiError };
