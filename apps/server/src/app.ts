import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import type { PlayerAuthenticator } from './auth/supabase-auth.js';
import { createLudoRoomClass } from './rooms/LudoRoom.js';

export function createGameServer(authenticate: PlayerAuthenticator): Server {
  const server = new Server({
    transport: new WebSocketTransport({
      pingInterval: 10_000,
      pingMaxRetries: 3,
    }),
    express: (app) => {
      app.get('/health', (_request, response) => {
        response.status(200).json({
          status: 'ok',
          service: 'friendly-clash-game-server',
        });
      });
    },
  });

  server.define('ludo', createLudoRoomClass(authenticate));
  return server;
}
