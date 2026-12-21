import type {
  NextFunction,
  Request,
  Response
} from 'express';

import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { changeCompanySchema } from '../schemas/auth.schema.js';
import authModel from '../models/api/auth.js';

import type {
  AccessTokenPayload
} from '../types/auth.js'; 

function isAccessTokenPayload(
  payload: unknown
): payload is AccessTokenPayload {
  if (
    typeof payload !== 'object' ||
    payload === null
  ) {
    return false;
  }

  const data = payload as Record<string, unknown>;

  return (
    typeof data.sub === 'number' && Number.isInteger(data.sub) && data.sub > 0 &&
    typeof data.username === 'string' && data.username.length > 0 &&
    changeCompanySchema.shape.companyId.safeParse(data.companyId).success &&
    typeof data.sessionId === 'string' && data.sessionId.length > 0
  );
}

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try { 
    const authorization = req.headers.authorization;

    if (!authorization) {
      res.status(401).json({
        message: 'Sesi login tidak ditemukan. Silakan login kembali',
        status: false,
        code: 'TOKEN_MISSING'
      });

      return;
    }

    const authorizationParts = authorization.trim().split(/\s+/);

    if (authorizationParts.length !== 2) {
      res.status(401).json({
        message: 'Sesi tidak valid. Silakan login kembali',
        status: false,
        code: 'TOKEN_FORMAT_INVALID'
      });

      return;
    }

    const [scheme, token] = authorizationParts;

    if (
      scheme.toLowerCase() !== 'bearer' ||
      !token
    ) {
      res.status(401).json({
        message: 'Sesi login tidak valid. Silakan login kembali',
        status: false,
        code: 'TOKEN_FORMAT_INVALID'
      });

      return;
    }
    // const authStart = performance.now();

    const decoded: unknown = jwt.verify(
      token,
      env.JWT_ACCESS_SECRET,
      {
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE
      }
    );
    
    // const jwtMs = performance.now() - authStart;
    if (!isAccessTokenPayload(decoded)) {
      res.status(401).json({
        message: 'Payload sesi login tidak valid. Silakan login kembali',
        status: false,
        code: 'TOKEN_PAYLOAD_INVALID'
      });

      return;
    }
 
    // const sessionStart = performance.now();
    const session = await authModel.findActiveSession(
      decoded.sessionId,
      decoded.sub
    );
    // console.log(session)

    // const sessionMs = performance.now() - sessionStart;
    // const authTotalMs = performance.now() - authStart;

    // console.log("[AUTH TIMING]", {
    //   jwtMs: Number(jwtMs.toFixed(2)),
    //   sessionMs: Number(sessionMs.toFixed(2)),
    //   authTotalMs: Number(authTotalMs.toFixed(2)),
    // });

    if (!session || session.companyId !== decoded.companyId) {
      res.status(401).json({
        message: 'Sesi login sudah tidak aktif. Silakan login kembali.',
        status: false,
        code: 'SESSION_INACTIVE'
      });

      return;
    }
 
    req.auth = {
      userId: decoded.sub,
      username: decoded.username,
      companyId: decoded.companyId,
      sessionId: decoded.sessionId
    };

    next();
  } catch (error: unknown) {
    if (error instanceof jwt.TokenExpiredError) {
      res.status(401).json({
        message: 'Sesi login telah berakhir. Silakan login kembali.',
        status: false,
        code: 'TOKEN_EXPIRED'
      });

      return;
    }

    if (error instanceof jwt.JsonWebTokenError) {
      res.status(401).json({
        message: 'Sesi login tidak valid. Silakan login kembali.',
        status: false,
        code: 'TOKEN_INVALID'
      });

      return;
    }

    next(error);
  }
}