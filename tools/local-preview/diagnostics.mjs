const safe = text => String(text).replace(/\s+/g, ' ').slice(0, 250);
const urlOnly = value => String(value).split(/[?#]/, 1)[0];
export const openKeyConnect = url => /^https:\/\/openkey\.so\/widget\/(?:embed\/)?connect(?:\?|$)/.test(url);

export function diagnostics(context, label, node, expected, ignoreOpenKey) {
  const errors = [];
  const ignored = url => ignoreOpenKey?.() && openKeyConnect(url);
  function http(status, url) { errors.push([`HTTP ${status}: ${urlOnly(url)}`, `${status} ${url}`]); }
  context.on('console', message => {
    if (message.type() !== 'error') return;
    const url = message.location().url;
    if (ignored(url)) return;
    const status = /^Failed to load resource:.*\b([45]\d\d)\b/.exec(message.text())?.[1];
    if (status && url) http(status, url);
    else errors.push([`console error: ${safe(message.text())}`]);
  });
  context.on('weberror', error => errors.push([`page exception: ${safe(error.error().message)}`]));
  context.on('response', response => {
    if (response.status() >= 400) http(response.status(), response.url());
  });
  context.on('requestfailed', request => {
    const error = request.failure()?.errorText;
    if (!ignored(request.url()) && error !== 'net::ERR_ABORTED') errors.push([`failed request: ${urlOnly(request.url())} ${error}`]);
  });
  return {
    async layout(page) {
      const [content, viewport] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      if (content > viewport) errors.push([`horizontal overflow: ${content}px content at ${viewport}px`]);
    },
    assert() {
      const issues = [...new Set(errors.filter(([, key]) => key !== `404 ${node}/invoke` && !expected?.has(key)).map(([message]) => message))];
      if (issues.length) throw new Error(`${label}: ${issues.slice(0, 6).join('; ')}`);
    },
  };
}
