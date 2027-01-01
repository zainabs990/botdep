'use strict';

const express = require('express');

function createApp() {
  const app = express();

  app.get('/', (req, res) => {
    res.status(200).send('Server is alive!');
  });

  app.get('/health', (req, res) => {
    res.status(200).json({
      status: 'healthy',
      uptime: process.uptime(),
    });
  });

  return app;
}

module.exports = { createApp };