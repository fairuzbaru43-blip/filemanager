const handlers = require("../lib/api-handlers");

module.exports = async (req, res) => {
  const route = req.query?.route;
  if (typeof route !== "string" || !Object.hasOwn(handlers, route)) {
    return res.status(404).json({ error: "Endpoint tidak ditemukan." });
  }
  return handlers[route](req, res);
};