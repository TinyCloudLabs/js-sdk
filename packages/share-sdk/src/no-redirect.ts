/** The statuses the Fetch standard treats as a redirect. */
const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/**
 * Send one request and refuse a redirect answer, so nothing in the request is
 * ever sent on to a redirect target. Rejects with a `TypeError`, as fetch does
 * for `redirect: "error"`; Cloudflare Workers do not accept that value.
 * With `"manual"`, browsers hide the answer behind an `opaqueredirect`
 * response of status 0; Workers, Node and Bun return the real 3xx.
 */
export async function fetchWithoutRedirect<Input>(
  fetchFn: (input: Input, init?: RequestInit) => Promise<Response>,
  input: Input,
  init: RequestInit = {},
): Promise<Response> {
  const response = await fetchFn(input, { ...init, redirect: "manual" });
  if (response.type === "opaqueredirect" || REDIRECT_STATUSES.has(response.status)) {
    void response.body?.cancel().catch(() => undefined);
    throw new TypeError("the request was answered with a redirect");
  }
  return response;
}
