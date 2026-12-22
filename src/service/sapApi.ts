import axios from "axios";
import type { docUploadPayload } from "../types/base.js";
import { AppError } from "../utils/AppError.js";

function getRawApiMessage(data: unknown): string | undefined {
  let payload = data;

  // Beberapa service mengirim detail error sebagai JSON string di field `error`.
  if (typeof payload === "object" && payload !== null && "error" in payload) {
    payload = payload.error;
  }

  if (typeof payload === "string") {
    const rawPayload = payload;
    try {
      payload = JSON.parse(payload);
    } catch {
      return rawPayload;
    }
  }

  if (typeof payload !== "object" || payload === null) return undefined;

  const body = payload as Record<string, unknown>;
  const sapError = body.sapError;
  if (typeof sapError === "object" && sapError !== null) {
    const sapMessage = (sapError as Record<string, unknown>).message;
    if (typeof sapMessage === "object" && sapMessage !== null) {
      const value = (sapMessage as Record<string, unknown>).value;
      if (typeof value === "string" && value.trim()) return value;
    }
    if (typeof sapMessage === "string" && sapMessage.trim()) return sapMessage;
  }

  if (typeof body.message === "string" && body.message.trim()) return body.message;
  return undefined;
}

function hasNoItems(data: unknown): boolean {
  const message = typeof data === "object" && data !== null && "message" in data
    ? data.message
    : data;
  return typeof message === "string" && /tidak ada item untuk/i.test(message);
}

export const hitProsesGrSap = async ({ docNum }: docUploadPayload) => {
  const noItems = new AppError(`Tidak ada item pada PO ${docNum} yang bisa diproses untuk GR.`, 404);
  try {
    const { data, status } = await axios.get(
      `http://103.169.73.35:31625/prosesgr/${encodeURIComponent(docNum)}`
    );

    if (hasNoItems(data)) throw noItems;
    if (data === false || data?.status === false || data?.success === false) {
      throw new AppError(`SAP gagal memproses GR untuk PO ${docNum}. Periksa status GR sebelum mencoba lagi.`, 502);
    }
    if (status === 202) {
      return `SAP menerima permintaan GR untuk PO ${docNum}. Periksa status GR untuk melihat hasilnya.`;
    }
    if (!data) {
      throw new AppError(`SAP belum mengonfirmasi hasil GR untuk PO ${docNum}. Periksa status GR sebelum mencoba lagi.`, 502);
    }
    return `GR untuk PO ${docNum} berhasil diproses di SAP.`;
  } catch (error: unknown) {
    if (!axios.isAxiosError(error)) throw error;

    if (error.response?.status === 404 && hasNoItems(error.response.data)) throw noItems;
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT" || error.response?.status === 504) {
      throw new AppError(`Waktu tunggu SAP habis. Periksa status GR untuk PO ${docNum} sebelum mencoba lagi.`, 504);
    }
    if (!error.response) {
      throw new AppError(`Koneksi ke SAP terputus. Periksa status GR untuk PO ${docNum} sebelum mencoba lagi.`, 503);
    }
    const message = getRawApiMessage(error.response.data);
    throw new AppError(message ?? `Hasil GR untuk PO ${docNum} belum bisa dikonfirmasi.`, 502);
  }
};

export const hitProsesGrProdSap = async ({ docNum }: docUploadPayload) => {
  const noItems = new AppError(`Tidak ada item pada PO ${docNum} yang bisa diproses untuk GR.`, 404);
  try {
    const { data, status } = await axios.get(
      `http://103.169.73.35:31008/production/${encodeURIComponent(docNum)}`
    );
  
    if (hasNoItems(data)) throw noItems;
    if (data === false || data?.status === false || data?.success === false) {
      if(data.message) {
        throw new AppError(data.message, 502);
      }
      if(typeof data.error === 'string'){ 
        throw new AppError(data.error, 502);
      }
      throw new AppError(`SAP gagal memproses GR untuk PRODUKSI ${docNum}. Periksa status GR sebelum mencoba lagi.`, 502);
    }
    if (status === 202) {
      return `SAP menerima permintaan GR untuk PRODUKSI ${docNum}. Periksa status GR untuk melihat hasilnya.`;
    }
    if (!data) {
      throw new AppError(`SAP belum mengonfirmasi hasil GR untuk PRODUKSI ${docNum}. Periksa status GR sebelum mencoba lagi.`, 502);
    }
    return `GR untuk PO ${docNum} berhasil diproses di SAP.`;
  } catch (error: unknown) { 
    if (!axios.isAxiosError(error)) throw error;

    if (error.response?.status === 404 && hasNoItems(error.response.data)) throw noItems;
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT" || error.response?.status === 504) {
      throw new AppError(`Waktu tunggu SAP habis. Periksa status GR untuk PRODUKSI ${docNum} sebelum mencoba lagi.`, 504);
    }
    if (!error.response) {
      throw new AppError(`Koneksi ke SAP terputus. Periksa status GR untuk PRODUKSI ${docNum} sebelum mencoba lagi.`, 503);
    }
    const message = getRawApiMessage(error.response.data);
    throw new AppError(message ?? `Hasil GR untuk PRODUKSI ${docNum} belum bisa dikonfirmasi.`, 502);
  }
};
