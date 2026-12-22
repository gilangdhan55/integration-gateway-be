import { Request } from "express";
import jwt from "jsonwebtoken";
import path from 'path';
import fs from 'fs'
import type { JwtPayload } from "jsonwebtoken";
import type { ZodError } from "zod";
import { typeCompany, typedbName, IExecVariable} from "../types/base.js";
import { env } from '../config/env.js';
import logger from "../config/logger.js";
import print from './console.js';
import { AppError } from "../utils/AppError.js";

const { PATH_FILE_ROOT } = env;
 
export const toArray = <T>(v: T | T[] | null | undefined): T[] => Array.isArray(v) ? v : v == null ? [] : [v];

export const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));
 
export function getErrorMessage(error: unknown): string {
  if (error instanceof AggregateError) {
    const messages = Array.from(error.errors)
      .map((item) => getErrorMessage(item))
      .filter(Boolean);

    return messages.join(" | ");
  }

  if (error instanceof Error) {
    const messages = [error.message];

    if (error.cause) {
      messages.push(getErrorMessage(error.cause));
    }

    return messages.filter(Boolean).join(" | ");
  }

  if (typeof error === "string") {
    return error;
  }

  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export function getErrorDetails(error: unknown): string {
  if (error instanceof AggregateError) {
    const errors = Array.from(error.errors)
      .map((item, index) => {
        return `[Error ${index + 1}]\n${getErrorDetails(item)}`;
      })
      .filter(Boolean);

    const aggregateStack = error.stack
      ? `\n[Aggregate Stack]\n${error.stack}`
      : "";

    return `${errors.join("\n\n")}${aggregateStack}`;
  }

  if (error instanceof Error) {
    const details: string[] = [];

    details.push(`Message: ${error.message}`);

    if (error.stack) {
      details.push(`Stack:\n${error.stack}`);
    }

    if (error.cause) {
      details.push(`Cause:\n${getErrorDetails(error.cause)}`);
    }

    return details.join("\n");
  }

  if (typeof error === "string") {
    return error;
  }

  try {
    return JSON.stringify(error, null, 2);
  } catch {
    return String(error);
  }
}

export function formatZodError(error: ZodError) {
  return {
    fields: error.issues.map((issue) => ({
      field: issue.path.reduce<string>((path, segment) => {
        if (typeof segment === "number") {
          return `${path}[${segment + 1}]`;
        }
        const field = String(segment);
        return path ? `${path}.${field}` : field;
      }, ""),
      message:
        issue.code === "invalid_type" &&
        issue.message.endsWith("received undefined")
          ? "Wajib diisi"
          : issue.code === "invalid_type" &&
              issue.message.endsWith("received NaN")
            ? "Harus berupa angka"
            : issue.message,
    })),
  };
}
 
export const isValidDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

 
export const chunkArray = <T>(items: T[], size: number): T[][] => {
  const chunks: T[][] = [];

  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }

  return chunks;
};

  
export const normalize = (value: unknown): string => {
  return String(value ?? "")
    .trim()
    .toUpperCase();
};

export function getPayload(req: Request): {
  status: boolean;
  message?: string;
  payload?: JwtPayload;
} {
  const token = req.cookies?.token || req.headers.authorization?.split(" ")[1];

  if (!token) {
    return { status: false, message: "Unauthorized - No Token Provided" };
  }
  const payload = jwt.decode(token) as JwtPayload;

  if (!payload) {
    return { status: false, message: "Unauthorized - Invalid Token" };
  }
  return { status: true, payload };
}

export function isSameDate(
  first: string | Date | null,
  second: string | Date | null,
): boolean {
  if (!first || !second) return false;

  const firstDate = new Date(first).toISOString().slice(0, 10); 
  const secondDate = new Date(second).toISOString().slice(0, 10);

  return firstDate === secondDate;
}
 
export function normalizeDate(dateStr: string | null): string | null {
  if (!dateStr) return null;
  const clean = dateStr.toString().replace(/[^0-9]/g, '');

  // 6 digit (YYMMDD)
  if (clean.length === 6) {
    const yy = Number(clean.substring(0, 2));
    const fullYear = yy >= 70 ? 1900 + yy : 2000 + yy; // asumsi 2000-an
    const mm = clean.substring(2, 4);
    const dd = clean.substring(4, 6);
    return `${fullYear}-${mm}-${dd}`;
  }

  // 8 digit (YYYYMMDD)
  if (clean.length === 8) {
    const y = clean.substring(0, 4);
    const m = clean.substring(4, 6);
    const d = clean.substring(6, 8);
    return `${y}-${m}-${d}`;
  }
 
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) { //YYYY-MM-DD
    return dateStr;
  }

  return null;
}

export function isValidNumericCommaString(input : string) : boolean {
  if (!input) return false;
  if (!/^[0-9,]+$/.test(input)) return false;
  if (input.startsWith(',') || input.endsWith(',')) return false;
  if (input.includes(',,')) return false;

  const parts = input.split(',');
  return parts.every(p => /^\d+$/.test(p));
}

type CompanyDbMap = Record<typeCompany, typedbName>;
 
export const dbName: CompanyDbMap = {
  pandurasa_id: "pandurasa_live",
  triboga_id: "triboga", 
  tsap3_id: "tsap3",
  wms_id: "wms_live"
};

export const setEnvPath = (basePath : string, pathEnv : string) : string =>  { 
  return basePath.replace(/^\.\/[^/]+/,`./${pathEnv.toUpperCase()}`);
}

export const setEnvPathLocal = (basePath : string, pathEnv : string) : string => { 
  return basePath.replace(/(\/sharing\/)[^/]+/,`$1${pathEnv.toUpperCase()}`);
}

export const getFUllPath = (pathTo: string) : string => { 
  const srcRoot     = path.join(path.dirname(PATH_FILE_ROOT), '..', '..'); 
  
  const envPath     = pathTo; 
  const folderPath  = path.isAbsolute(envPath) ? envPath : path.join(srcRoot, envPath);

  if (!fs.existsSync(folderPath)) {
    fs.mkdirSync(folderPath, { recursive: true });
    console.log(`📁 Folder dibuat: ${folderPath}`);
  } 
  
  return folderPath;
}

export const deleteFiles = async (folderPath: string, deletedFiles: Set<string>) => {
  logger.info(`[FILES] Menghapus file lama di folder: ${folderPath}`);
  for (const item of deletedFiles) {
    if (!item) continue;
    const filePath = path.join(folderPath, item);
    logger.info(`[FILES] Menghapus file: ${filePath}`);
    try {
      // await fsp.unlink(filePath);
      print.success(`[FILES] Deleted old file: ${item}`);
    } catch (error: unknown) {
      if(error instanceof Error) {
        logger.error(`[FILES] Error deleting file: ${error.message}`); 
      } 
    }
  }
}

export const execVariableFtp =  (
  docNums: string
) : IExecVariable => {
  const isRange           = docNums.includes("-");
  const isMultiple        = docNums.includes(",");
  const isValidRange      = isRange && docNums.split("-").length === 2 && docNums.length <= 25;
  const isValidMultiple   = isMultiple && isValidNumericCommaString(docNums);
  
  if (isValidRange) {
    const range     = docNums.toString().split("-");
    const noDocOne  = range[0].trim().slice(0, 9);
    const noDocTwo  = range[1].trim().slice(0, 9);
    return {
      operator: 'between', 
      docNumCondition: noDocOne,
      docNumConditionTo: noDocTwo,
      docNums: Array.from({ length: Number(noDocTwo) - Number(noDocOne) + 1 }, (_, i) => Number(noDocOne) + i)
    } 
  } 

  if (isValidMultiple) {
    const explode = docNums.toString().split(",");
    const arrIn   = explode
    .map((item: string) => item.trim().slice(0, 9))
    .join(", "); 
    return {
      operator: 'in', 
      docNumCondition: arrIn,
      docNumConditionTo: null,
      docNums: explode
    } 
  }   

  if (docNums.length > 9)
    throw new AppError(
      `docNum must be 1–9 digits, a "A-B" range, or comma-separated 1–9 digit numbers`,
      400,
    );
    
  return {
    operator: '=', 
    docNumCondition: `${docNums}`,
    docNumConditionTo: null,
    docNums: [docNums]
  }  
}
 
export const cleanEnter = (s: string) => s.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();  
