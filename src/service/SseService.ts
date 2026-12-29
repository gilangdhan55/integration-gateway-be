import { Response } from 'express';
import authModel from '../models/api/auth.js';
import logger from '../config/logger.js';

interface ISseClient {
  userId: number;
  username: string;
  companyId: string;
  sessionId: string;
  response: Response;
}

class SseService {
  private clients = new Set<ISseClient>();

  /**
   * Tambah client SSE
   */
  addClient(client: ISseClient): void {
    this.clients.add(client);
  }

  /**
   * Hapus hanya koneksi yang ditutup
   */
  removeClient(client: ISseClient): void {
    this.clients.delete(client);
  }

    /**
     * Write event ke response SSE
     */
  write(
    client: ISseClient,
    event: string,
    data: unknown,
  ): void {
    client.response.write(`event: ${event}\n`);
    client.response.write(`data: ${JSON.stringify(data)}\n\n`);
  }

  /**
   * Kirim ke session/device tertentu
   */
  sendToSession(
    sessionId: string,
    event: string,
    data: unknown,
  ): boolean {
    let sent = false;
    for (const client of this.clients) {
      if (client.sessionId !== sessionId) continue;
      this.write(client, event, data);
      sent = true;
    }
    return sent;
  }

    /**
     * Kirim ke semua session milik user
     */
  sendToUser(
    userId: number,
    event: string,
    data: unknown,
  ): number {
    let sent = 0;
    for (const client of this.clients.values()) {
      if (client.userId !== userId) {
        continue;
      }
      this.write(client, event, data);
      sent++;
    } 
    return sent;
  }

    /**
     * Kirim ke semua user dalam company
     */
  async sendToCompany(
    companyId: string,
    event: string,
    data: unknown,
    signal?: AbortSignal,
  ): Promise<number> {
    if (!this.clients.size) return 0;
    const sessions = await authModel.activeSessionIdsForCompany(companyId, signal);
    signal?.throwIfAborted();
    let sent = 0;
    for (const client of this.clients) {
      if (!sessions.has(client.sessionId.toLowerCase())) continue;
      if (client.response.destroyed || client.response.writableEnded) continue;
      try {
        this.write(client, event, data);
        sent++;
      } catch (error) {
        logger.error(`SSE write failed for ${event}: ${String(error)}`);
      }
    }

    return sent;
  }

  /**
   * Kirim ke semua client yang sedang connect
   */
  broadcast(
    event: string,
    data: unknown,
  ): number {
    let sent = 0;

    for (const client of this.clients.values()) {
      this.write(client, event, data);

      sent++;
    }

    return sent;
  }

  /**
   * Cek apakah session sedang connect
   */
  hasSession(sessionId: string): boolean {
    for (const client of this.clients) {
      if (client.sessionId === sessionId) return true;
    }
    return false;
  }

  /**
   * Total koneksi SSE aktif
   */
  getClientCount(): number {
    return this.clients.size;
  }
}

export const sseService = new SseService();
