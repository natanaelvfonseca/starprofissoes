/**
 * A same-site subdomain can submit a browser request even with a SameSite=Lax
 * session cookie. Reject browser requests that are not same-origin before
 * processing state-changing operations containing financial or identity data.
 *
 * This is a defense in depth check, not a replacement for authorization,
 * signed integrations or properly configured reverse proxy boundaries.
 */
export function isSameOriginMutation(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (site && site !== "same-origin" && site !== "none") return false;

  const originRaw = request.headers.get("origin");
  if (!originRaw) return true;

  let source: URL;
  try {
    source = new URL(originRaw);
  } catch {
    return false;
  }
  if (!["https:", "http:"].includes(source.protocol) ||
      source.username || source.password || source.pathname !== "/" ||
      source.search || source.hash) return false;

  const target = new URL(request.url);
  if (source.origin === target.origin) return true;

  // Behind EasyPanel, the app URL can be an internal host while browser Origin
  // is the public HTTPS host. Host/proto are supplied by the proxy on ingress.
  const forwardedHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ??
    target.protocol.replace(":","");
  if (!forwardedHost || !/^(?:[a-z0-9-]+\.)*[a-z0-9-]+(?::\d{1,5})?$/i.test(forwardedHost)) return false;
  if (forwardedProto !== "http" && forwardedProto !== "https") return false;
  return source.origin === forwardedProto + "://" + forwardedHost;
}
