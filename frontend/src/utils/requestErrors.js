// Shared helper: turn an axios error (from src/services/api.js) into a
// detailed, human-readable message that NEVER hides the real cause.
// - When the backend responded, its message + HTTP status is surfaced.
// - When it did not (network / timeout / non-JSON body, e.g. an HTML 404
//   from a stale backend), the status/URL/detail is reported instead.
export function describeApiError(error, fallbackLabel = 'Request failed') {
  const response = error?.response;
  const url = error?.config?.url;

  if (response) {
    const backendMessage = response.data?.message;
    if (backendMessage) {
      return `${backendMessage} (HTTP ${response.status})`;
    }
    return `Request failed with HTTP ${response.status} ${response.statusText || ''}${url ? ` — ${url}` : ''}`;
  }

  let detail = error?.code || 'Network error';
  if (error?.message && error.message !== error.code) {
    detail = error.message;
  }
  return `${fallbackLabel}: ${detail}${url ? ` — ${url}` : ''}`;
}