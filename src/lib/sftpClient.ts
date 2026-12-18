import { env } from "../config/env.js";
import SFTPClient from "ssh2-sftp-client";
import logger from "../config/logger.js";

let sftp: SFTPClient | null = null;
let connectingPromise: Promise<SFTPClient> | null = null;
let sftpId: string | null = null;


function newId() {
  return Math.random().toString(36).substring(2, 10);
}

async function safeClose(client: SFTPClient) {
  try {
    logger.info(`[SFTP] Closing connection (id=${sftpId})`);
    await client.end();
    logger.info(`[SFTP] Connection closed (id=${sftpId})`);
  } catch (err) {
    logger.warn(`[SFTP] Safe close error: ${err}`);
  }
}

async function connectSFTP(): Promise<SFTPClient> {
  const { FTP_HOST, FTP_PORT, FTP_USER, FTP_PASS } = env;

  if(!FTP_HOST || !FTP_PORT || !FTP_USER || !FTP_PASS) {
    throw new Error("FTP_HOST, FTP_PORT, FTP_USER, and FTP_PASS must be defined in environment variables."); 
  }
  const client = new SFTPClient();
  const id = newId();
  sftpId = id;

  logger.info(`[SFTP] Connecting (id=${id})`);

  await client.connect({
    host: FTP_HOST!,
    port: Number(FTP_PORT ?? 22),
    username: FTP_USER!,
    password: FTP_PASS!,
  });

  logger.info(`[SFTP] Connected (id=${id})`);

  client.on("close", () => {
    logger.warn(`[SFTP] Connection closed event (id=${id})`);
    sftp = null;
  });

  client.on("end", () => {
    logger.warn(`[SFTP] Connection ended (id=${id})`);
    sftp = null;
  });

  client.on("error", (err) => {
    logger.error(`[SFTP] Error (id=${id}): ${err.message}`);
    sftp = null;
  });

  return client;
}

export async function getSFTP(): Promise<SFTPClient> {
  if (sftp) return sftp;
  if (connectingPromise) return connectingPromise;

  connectingPromise = (async () => {
    try {
      if (sftp) {
        await safeClose(sftp);
        sftp = null;
      }

      sftp = await connectSFTP();
      return sftp;
    } finally {
      connectingPromise = null;
    }
  })();

  return connectingPromise;
}