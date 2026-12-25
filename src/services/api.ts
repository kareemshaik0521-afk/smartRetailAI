import axios from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

let inMemoryToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setApiAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function registerUnauthorizedHandler(cb: () => void): void {
  onUnauthorizedCallback = cb;
}

api.interceptors.request.use((config) => {
  if (inMemoryToken) {
    config.headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    const contentType = String(response.headers?.['content-type'] ?? '');
    if (
      typeof response.data === 'string' &&
      (contentType.includes('text/html') || response.data.trimStart().startsWith('<!doctype'))
    ) {
      return Promise.reject(
        new Error(
          'Backend API is not available at this URL. GitHub Pages only hosts static files—open your full-stack hosted app or set VITE_API_BASE_URL to your backend server.'
        )
      );
    }
    return response;
  },
  (error) => {
    if (axios.isAxiosError(error)) {
      if (error.response?.status === 401) {
        const url = error.config?.url ?? '';
        if (!url.includes('/auth/login') && !url.includes('/auth/register')) {
          onUnauthorizedCallback?.();
        }
      } else if (error.response?.status === 404) {
        const contentType = String(error.response.headers?.['content-type'] ?? '');
        if (contentType.includes('text/html')) {
          return Promise.reject(
            new Error(
              'Backend API endpoint not found. Static hosts like GitHub Pages cannot run the Express server, SQLite database, or Gemini API—use the hosted full-stack server URL or configure VITE_API_BASE_URL.'
            )
          );
        }
      }
    }
    return Promise.reject(error);
  }
);

export function getErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { error?: string; details?: string[] } | undefined;
    if (data?.details?.length) {
      return `${data.error ?? 'Error'}: ${data.details.join('; ')}`;
    }
    if (data?.error) return data.error;
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return 'An unexpected error occurred.';
}
