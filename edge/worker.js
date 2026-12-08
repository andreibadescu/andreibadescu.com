/**
 * Serves andreibadescu.com from the Cloudflare Pages project `andreibadescu-site`.
 *
 * A zone route runs this Worker for every request to the apex and passes it to the Pages production
 * deployment, so a push to main still goes live on andreibadescu.com without redeploying this Worker.
 * It exists because attaching the apex to the Pages project directly needs its DNS record pointed at
 * andreibadescu-site.pages.dev. Once that is done (Pages → Custom domains), delete the route and
 * this Worker.
 */
const ORIGIN = 'andreibadescu-site.pages.dev';

export default {
  /** @param {Request} request */
  async fetch(request) {
    const url = new URL(request.url);
    const publicHost = url.host;
    url.host = ORIGIN;
    const response = await fetch(new Request(url, request), { redirect: 'manual' });
    // Keep visitors on the public hostname if Pages ever answers with an absolute redirect.
    const location = response.headers.get('location');
    if (!location || !location.includes(ORIGIN)) return response;
    const headers = new Headers(response.headers);
    headers.set('location', location.replace(ORIGIN, publicHost));
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};
