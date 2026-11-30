import { io, type Socket } from 'socket.io-client';
import { apiBaseUrl } from './api';

export function connectInvoiceAccessSocket(token: string): Socket {
  const origin = apiBaseUrl || window.location.origin;
  return io(`${origin}/invoice-access`, {
    auth: { token },
    reconnection: true,
    reconnectionAttempts: Infinity,
    transports: ['websocket', 'polling'],
  });
}
