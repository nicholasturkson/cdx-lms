import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import {WebSocketServer} from 'ws';
import {verifyAuthToken} from './server/auth.ts';
import {conferenceRoomManager} from './server/conference.ts';
import {initDatabase, seedDemoData} from './server/db.ts';
import {processNextBackgroundJob} from './server/domain.ts';
import {createApiRouter} from './server/routes.ts';

async function startServer(): Promise<void> {
  const app = express();
  const port = Number(process.env.PORT ?? 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);
  app.use(express.json({limit: '4mb'}));

  const db = initDatabase();
  seedDemoData(db);

  app.use('/api', createApiRouter(db));

  // Background worker loop for SMS/WhatsApp weekly digests & PDF preparation
  const workerTimer = setInterval(() => {
    try {
      processNextBackgroundJob(db);
    } catch (err) {
      console.error('Background worker error:', err);
    }
  }, 2000);
  workerTimer.unref();

  if (!isProd) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true, hmr: false, ws: false},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, {maxAge: '1d'}));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({noServer: true});

  server.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (reqUrl.pathname !== '/ws/conference') {
        socket.destroy();
        return;
      }
      const token = reqUrl.searchParams.get('token') ?? '';
      const sessionId = reqUrl.searchParams.get('sessionId') ?? '';
      const participantId = reqUrl.searchParams.get('participantId') ?? '';
      const auth = verifyAuthToken(token);
      if (!auth || !sessionId || !participantId) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      const participant = conferenceRoomManager.getParticipant(sessionId, participantId);
      if (!participant || participant.userId !== auth.id || participant.schoolId !== auth.schoolId) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        conferenceRoomManager.attachWebSocket(sessionId, auth.schoolId, participantId, ws);

        ws.on('message', (raw) => {
          try {
            const msg = JSON.parse(String(raw)) as {
              type?: string;
              toParticipantId?: string;
              signalType?: 'offer' | 'answer' | 'ice';
              payload?: unknown;
              audioEnabled?: boolean;
              videoEnabled?: boolean;
              screenSharing?: boolean;
              handRaised?: boolean;
              message?: string;
            };
            if (msg.type === 'webrtc:signal' && msg.toParticipantId && msg.signalType) {
              conferenceRoomManager.relayWebRtcSignal({
                sessionId,
                fromParticipantId: participantId,
                toParticipantId: msg.toParticipantId,
                signalType: msg.signalType,
                payload: msg.payload,
              });
            } else if (msg.type === 'peer:media') {
              conferenceRoomManager.updateMedia({
                sessionId,
                participantId,
                audioEnabled: msg.audioEnabled,
                videoEnabled: msg.videoEnabled,
                screenSharing: msg.screenSharing,
                handRaised: msg.handRaised,
              });
            } else if (msg.type === 'chat:message' && typeof msg.message === 'string' && msg.message.trim()) {
              conferenceRoomManager.addChatMessage({
                sessionId,
                senderParticipantId: participantId,
                senderName: participant.displayName,
                senderRole: participant.role,
                message: msg.message,
              });
            }
          } catch {
            // Ignore malformed socket frames
          }
        });

        ws.on('close', () => {
          conferenceRoomManager.leaveParticipant(db, sessionId, auth.schoolId, participantId);
        });
      });
    } catch {
      socket.destroy();
    }
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`Codex LMS server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Codex LMS server:', err);
  process.exit(1);
});
