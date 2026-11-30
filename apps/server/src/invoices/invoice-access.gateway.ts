import { Injectable } from '@nestjs/common';
import { OnGatewayConnection, OnGatewayDisconnect, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/provider-categories.js';

type AuthenticatedSocket = Socket & { data: { user?: AuthenticatedUser } };

@Injectable()
@WebSocketGateway({ namespace: '/invoice-access', cors: { origin: true, credentials: true } })
export class InvoiceAccessGateway implements OnGatewayConnection<AuthenticatedSocket>, OnGatewayDisconnect<AuthenticatedSocket> {
  @WebSocketServer() private server!: Server;

  constructor(private readonly auth: AuthService) {}

  async handleConnection(client: AuthenticatedSocket) {
    const token = client.handshake.auth?.token;
    if (typeof token !== 'string' || !token) {
      client.disconnect(true);
      return;
    }
    try {
      const user = await this.auth.authenticateAccessToken(token);
      client.data.user = user;
      await client.join(`invoice-user:${user.id}`);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(_client: AuthenticatedSocket) {}

  notifyMembershipChanged(userId: string, membership: object) {
    this.server?.to(`invoice-user:${userId}`).emit('membership:updated', membership);
  }
}
