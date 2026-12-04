import { createServer as createHttpServer } from 'node:http';
import { createEndpoint, createRouter, Server } from '@colyseus/core';
import type { RandomSource } from '@friendly-clash/game-core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import type { PlayerAuthenticator } from './auth/supabase-auth.js';
import { secureRandom } from './lib/random.js';
import { createLudoRoomClass } from './rooms/LudoRoom.js';

export function createGameServer(authenticate: PlayerAuthenticator, rng: RandomSource = secureRandom): Server {
  const httpServer = createHttpServer();
  const server = new Server({
    transport: new WebSocketTransport({
      server: httpServer,
      pingInterval: 10_000,
      pingMaxRetries: 3,
    }),
  });
  server.router = createRouter({
    health: createEndpoint('/health', { method: 'GET' }, async () => ({
      status: 'ok',
      service: 'friendly-clash-game-server',
    })),
  });
  server.define('ludo', createLudoRoomClass(authenticate, rng));
  return server;
}
