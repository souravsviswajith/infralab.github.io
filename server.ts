import 'dotenv/config';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  createSimulationRouter,
  simulationEngine,
  startSimulationTickLoop,
} from './src/routes/simulation.ts';
import { createPersistenceRouter } from './src/routes/persistence.ts';
import { createAiRouter } from './src/routes/ai.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function bootstrapServer() {
  const app = express();

  // Apply rate limiting before API, static asset, and fallback handlers.
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  });
  app.use(limiter);

  app.use(express.json({ limit: '12mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/simulation' });

  const broadcastMessage = (payload: unknown) => {
    const serialized = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  };

  wss.on('connection', (ws) => {
    const snap = simulationEngine.getSnapshot();
    ws.send(
      JSON.stringify({
        type: 'snapshot',
        sequenceNumber: snap.lastSequenceNumber,
        stateVersion: snap.stateVersion,
        snapshot: snap,
      })
    );
  });

  simulationEngine.subscribe((event) => {
    broadcastMessage({
      type: 'event',
      sequenceNumber: event.sequenceNumber,
      stateVersion: event.stateVersion,
      event,
    });
  });

  app.get('/api/health', (_req, res) => {
    const snap = simulationEngine.getSnapshot();
    res.json({
      status: 'ok',
      executionMode: snap.executionMode,
      stateVersion: snap.stateVersion,
      lastSequenceNumber: snap.lastSequenceNumber,
    });
  });

  app.use('/api/simulation', createSimulationRouter());
  app.use(
    '/api',
    createPersistenceRouter(() => {
      const snap = simulationEngine.getSnapshot();
      broadcastMessage({
        type: 'snapshot',
        sequenceNumber: snap.lastSequenceNumber,
        stateVersion: snap.stateVersion,
        snapshot: snap,
      });
    })
  );
  app.use('/api/ai', createAiRouter());

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  startSimulationTickLoop();

  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`InfraLab control plane listening on http://0.0.0.0:${port}`);
  });
}

bootstrapServer().catch((err) => {
  console.error('Failed to start InfraLab server:', err);
  process.exit(1);
});
