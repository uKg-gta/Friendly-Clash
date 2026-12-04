import { createServer as createHttpServer } from 'node:http';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import type { PlayerAuthenticator } from './auth/supabase-auth.js';
import { createLudoRoomClass } from './rooms/LudoRoom.js';

export function createGameServer(authenticate: PlayerAuthenticator): Server {
  const httpServer = createHttpServer((request, response) => {
    if (request.method === 'GET' && request.url === '/health') {
      response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ status: 'ok', service: 'friendly-clash-game-server' }));
      return;
    }
    response.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ error: 'not_found' }));
  });

  const server = new Server({
    transport: new WebSocketTransport({
      server: httpServer,
      pingInterval: 10_000,
      pingMaxRetries: 3,
    }),
  });
  server.define('ludo', createLudoRoomClass(authenticate));
  return server;
}
