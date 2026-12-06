const handlers = require("../lib/api-handlers");
const endpointNames = new Set(Object.keys(handlers));

function resolveEndpoint(req) {
  const queryValue = req.query?.endpoint ?? req.query?.route;
  const queryRoute = Array.isArray(queryValue) ? queryValue[0] : queryValue;
  const candidates = [queryRoute];
  try {
    const requestUrl = new URL(req.url || "/", "http://localhost");
    candidates.push(requestUrl.searchParams.get("endpoint"));
    candidates.push(requestUrl.searchParams.get("route"));
    candidates.push(requestUrl.pathname);
  } catch {}
  for (const name of ["x-invoke-path", "x-matched-path", "x-original-url", "x-forwarded-uri"]) {
    const value = req.headers?.[name];
    if (typeof value === "string") candidates.push(value);
  }
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    if (endpointNames.has(candidate)) return candidate;
    const match = candidate.match(/(?:^|\/)api\/([a-z]+)(?:[/?#]|$)/);
    if (match && endpointNames.has(match[1])) return match[1];
  }
  return null;
}

module.exports = async (req, res) => {
  const route = resolveEndpoint(req);
  if (!route) return res.status(404).json({ error: "Endpoint tidak ditemukan." });
  return handlers[route](req, res);
};