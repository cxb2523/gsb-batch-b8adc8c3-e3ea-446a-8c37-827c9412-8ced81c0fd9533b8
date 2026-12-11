const express = require('express');
const { resolve } = require('path');
const Players = require('./Players');
const metrics = require('./metrics');

const app = express();

// Machine-readable state for acceptance/soak checks (player count and live
// ids). These endpoints only report scalars/current keys; they keep no history.
app.get('/api/state', (req, res) => {
  res.json({
    count: Players.count(),
    uids: Players.keys(),
  });
});

app.get('/api/metrics', (req, res) => {
  res.json(metrics.getMetrics(Players.count()));
});

// The page has no favicon asset; answer cleanly instead of logging a 404.
app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

// Static assets. `public/` holds the page shell and styles. The client bundle
// lives next to this server file's `client` directory:
//   - compiled run: build/server/app.js -> build/client (tsc output)
//   - direct source run: src/server/app.js -> src/client (plain JS source)
// The previous `../../build/client` path is equivalent for the compiled run.
app.use(express.static(resolve(__dirname, '../../public')));
app.use(express.static(resolve(__dirname, '../client')));

module.exports = app;
