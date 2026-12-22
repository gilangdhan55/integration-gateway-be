// routes/sse.route.ts

import { Router } from 'express';
import { sseService } from '../../service/SseService.js';
import { authenticate } from '../../middleware/authenticate.js';
 
const sseRoutes = Router();

sseRoutes.get('/events', authenticate, (req, res) => {
  if (!req.auth) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized',
    });
  }
  const { userId, username, companyId, sessionId } = req.auth;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.setHeader('Connection', 'keep-alive');

  res.flushHeaders();

  const client = {
    userId,
    username,
    companyId,
    sessionId,
    response: res,
  };
  sseService.addClient(client);

  sseService.write(
    client,
    'connected',
    {
      message: 'SSE connected',
    },
  );

  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 30_000);

  res.on('close', () => {
    clearInterval(heartbeat);

    sseService.removeClient(client);
  });
});

sseRoutes.get('/test', authenticate, (req, res) => {
  if (!req.auth) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized',
    });
  }

  const { sessionId } = req.auth;

  const sent = sseService.sendToSession(
    sessionId,
    'test-message',
    {
        message: 'Hello dari Express SSE',
        timestamp: new Date().toISOString(),
    },
  );

  return res.json({
    success: true,
    sseSent: sent,
    message: sent ? 'SSE berhasil dikirim' : 'Session tidak memiliki koneksi SSE',
  });
});

sseRoutes.get('/test-all', authenticate, (req, res) => {
  if (!req.auth) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized',
    });
  }

  const sent = sseService.broadcast(
    'test-message',
    {
      message: 'Hello semua user',
      timestamp: new Date().toISOString(),
    },
  );

  return res.json({
    success: true,
    totalSent: sent,
    message: `SSE dikirim ke ${sent} client`,
  });
});

export default sseRoutes;
