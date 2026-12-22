import { Response } from 'express';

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
  sendToCompany(
    companyId: string,
    event: string,
    data: unknown,
  ): number {
    let sent = 0;

    for (const client of this.clients.values()) {
      if (client.companyId !== companyId) {
        continue;
      }

      this.write(client, event, data);

      sent++;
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
