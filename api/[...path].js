"use strict";

const { createApp } = require("../server.js");

let app;

module.exports = async function apiHandler(req, res) {
  if (!app) app = createApp({ serveStatic: false });
  return app.handler(req, res);
};
