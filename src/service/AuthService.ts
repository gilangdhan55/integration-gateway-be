import { db } from "../config/db.js"; 
import jwt from 'jsonwebtoken';
import { AppError } from "../utils/AppError.js";
import {env} from "../config/env.js";
import { LoginPayload } from "../schemas/auth.schema.js";
import { AccessTokenPayload, ISessionUser, LoginResult, RefreshTokenResult } from "../types/auth.js";
import type { AuthenticatedUser } from "../types/auth.js";
import type { typeCompany } from "../types/base.js";
import authModel from "../models/api/auth.js";
import {
  createHash,
  randomBytes,
  randomUUID
} from 'node:crypto';
import baseModel from "../models/api/baseModel.js";
 

class AuthService { 
  private readonly accessTokenExpiresIn = 15 * 60; // 15 menit
  // private readonly accessTokenExpiresIn =  15; // 15 detik dlu
  private readonly JWT_ACCESS_SECRET = env.JWT_ACCESS_SECRET;
  
  async login(payload: LoginPayload): Promise<LoginResult> {
    const { username, password, companyId, remember, ipAddress, userAgent } = payload;
    const company = await baseModel.getCompany(companyId);

    if (Array.isArray(company) || !company?.dbName) throw new AppError("Company tidak valid", 401);

    const user = await authModel.findByUsername(username);

    if (!user) {
      throw new AppError("Akun tidak ditemukan", 404);
    }

    if (user.password.toLowerCase() !== password.toLowerCase()) {
      throw new AppError("Username atau password tidak sesuai", 401);
    }
    
    const refreshTokenLifetime = remember ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;

    const refreshTokenExpiresAt = new Date(Date.now() + refreshTokenLifetime);
    const sessionId             = randomUUID();
    const refreshToken          = randomBytes(64).toString("hex");
    const refreshTokenHash      = this.hashRefreshToken(refreshToken);

    const sessionData: ISessionUser = {
      id: sessionId,
      userId: user.id,
      username: user.username,
      companyId,
      refreshTokenHash,
      userAgent: userAgent,
      ipAddress: ipAddress,
      rememberMe: remember,
      expiresAt: refreshTokenExpiresAt,
    };

    await db.transaction(async (trx) => {
      await authModel.createSession(sessionData, trx);
    });

    const accessToken = this.createAccessToken({
      sub: user.id,
      username: user.username,
      companyId,
      dbName: company.dbName,
      sessionId,
    });

    return {
      companyId,
      accessToken,
      refreshToken,
      expiresIn: this.accessTokenExpiresIn,
      refreshTokenExpiresAt,
      user: {
        id: user.id,
        fullname: user.fullname,
        username: user.username, 
        avatar: user.avatar
      },
    };
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) {
      return;
    }
    const refreshTokenHash = this.hashRefreshToken(refreshToken);
    await authModel.revokeSessionByTokenHash(refreshTokenHash, "LOGOUT");
  }

  async refresh(
    currentRefreshToken: string | undefined,
    change?: { companyId: typeCompany; auth: AuthenticatedUser },
  ): Promise<RefreshTokenResult> {
    if (!currentRefreshToken) {
      throw new AppError(
        "Sesi login tidak ditemukan. Silakan login kembali.",
        401,
      );
    }

    const currentTokenHash = this.hashRefreshToken(currentRefreshToken);

    const session = await authModel.findActiveSessionByTokenHash(currentTokenHash);
 
    if (!session) {
      throw new AppError(
        "Sesi login sudah tidak aktif. Silakan login kembali.",
        401,
      );
    }
     
    if (change && (
      session.id.toLowerCase().trim() !== change.auth.sessionId.toLowerCase().trim() ||
      session.userId !== change.auth.userId ||
      session.companyId !== change.auth.companyId
    )) {
      throw new AppError("Sesi login tidak valid. Silakan login kembali.", 401);
    }

    const companyId = change?.companyId ?? session.companyId;
    if (!companyId) {
      throw new AppError("Company belum dipilih. Silakan login kembali.", 401);
    }

    const company = await baseModel.getCompany(companyId);
    if (Array.isArray(company) || !company?.dbName) throw new AppError("Company tidak valid", 401);

    const user = await authModel.findById(session.userId);

    if (!user) {
      throw new AppError("Akun tidak ditemukan", 401);
    }

    // if (!user.isActive) {
    //   throw new AppError("Akun sudah tidak aktif", 403);
    // }
 
    const newRefreshToken     = randomBytes(64).toString("hex");
    const newRefreshTokenHash = this.hashRefreshToken(newRefreshToken);
 
    const accessToken = this.createAccessToken({
      sub: user.id,
      username: user.username,
      companyId,
      dbName: company.dbName,
      sessionId: session.id,
    });
 
    await db.transaction(async (trx) => {
      const affectedRows = await authModel.rotateRefreshToken(
        session.id,
        currentTokenHash,
        newRefreshTokenHash,
        companyId,
        trx,
      );

      if (affectedRows !== 1) {
        throw new AppError(
          "Sesi login tidak valid. Silakan login kembali.",
          401,
        );
      }
    });

    return {
      companyId,
      accessToken,
      refreshToken: newRefreshToken,
      expiresIn: this.accessTokenExpiresIn,
      refreshTokenExpiresAt: new Date(session.expiresAt), 
      user: {
        id: user.id,
        fullname: user.fullname,
        username: user.username, 
        avatar: user.avatar
      },
    };
  }

  private createAccessToken(payload: AccessTokenPayload): string {
    const secret = this.JWT_ACCESS_SECRET;

    if (!secret) {
      throw new Error("JWT_ACCESS_SECRET belum dikonfigurasi");
    }

    return jwt.sign(payload, secret, {
      expiresIn: this.accessTokenExpiresIn,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    });
  }

  private hashRefreshToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }
}


export default new AuthService();
