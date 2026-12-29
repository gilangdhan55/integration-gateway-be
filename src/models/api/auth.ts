import BaseModel from './baseModel.js';
 
import logger from '../../config/logger.js';

import type { ActiveSession, IActiveUserSession, ISessionUser, IUser, IUserLocation } from '../../types/auth.js';
import type { typeCompany } from '../../types/base.js';
import { Knex } from 'knex';
import { getToday } from '../../helper/date-helper.js';

class AuthModel extends BaseModel {
  static async findByUsername(username: string): Promise<IUser | undefined> {
    try {
      const db = this.db;
      // you query table auth
      const builder = db
        .fromRaw("[APPSRV].[pkap].dbo.master_users")
        .select([
          "id",
          "fullname",
          "username",
          "password",
          db.raw(`CAST(
            CASE
              WHEN statuskar = 'active' THEN 1
              ELSE 0
            END
            AS BIT
          ) AS isActive`),
          db.raw('[image] as avatar')
        ])
        .where("username", username)
        .first();

      const result = await this.query(builder);
      return result as IUser | undefined;
    } catch (error: unknown) {
      logger.error(`Error in findByUsername: ${String(error)}`);
      throw error;
    }
  }

  static async findUserLocations(
    userId: number,
  ): Promise<IUserLocation[] | []> {
    try {
      const db = this.db;
      const result = await db("M_UserLocation")
        .distinct("IdUser", "location")
        .where("IdUser", userId);

      return result;
    } catch (error: unknown) {
      logger.error(`Error in findUserLocations: ${String(error)}`);
      throw error;
    }
  }

  static async revokeSessionByTokenHash(
    refreshTokenHash: string,
    reason = "LOGOUT",
  ): Promise<number> {
    try {
      const db = this.db;
      const affectedRows = await db
        .withSchema("dbo")
        .table("Tx_UserSession")
        .where("RefreshTokenHash", refreshTokenHash)
        .whereNull("RevokedAt")
        .where("ExpiresAt", ">", getToday("yyyy-mm-dd hh:ii:ss"))
        .update({
          RevokedAt: getToday("yyyy-mm-dd hh:ii:ss"),
          RevokeReason: reason,
        });

      return affectedRows;
    } catch (error: unknown) {
      logger.error(`Error in revokeSessionByTokenHash: ${String(error)}`);

      throw error;
    }
  }

  static async createSession(
    session: ISessionUser,
    trx: Knex = this.db,
  ): Promise<any> {
    try {
      const result = await trx("Tx_UserSession").insert(session).returning("Id");
      return result;
    } catch (error: unknown) {
      logger.error(`Error in createSession: ${String(error)}`);
      throw error;
    }
  }

  static async activeSessionIdsForCompany(companyId: string, signal?: AbortSignal): Promise<Set<string>> {
    const query = this.db('dbo.Tx_UserSession')
      .where('CompanyId', companyId)
      .whereNull('RevokedAt')
      .where('ExpiresAt', '>', new Date())
      .select('Id');
    const rows = await this.queryDocumentList<{ Id: string }>(query, signal);
    return new Set(rows.map(row => row.Id.toLowerCase()));
  }

  static async findActiveSession(
    sessionId: string,
    userId: string | number,
  ): Promise<ActiveSession | undefined> {
    try {
      // const start = performance.now();
      const db = this.db;
      const result = await db.raw(
        `
          SELECT TOP (1)
            Id AS id,
            UserId AS userId,
            CompanyId AS companyId
          FROM dbo.Tx_UserSession
          WHERE Id = ?
            AND UserId = ?
            AND RevokedAt IS NULL
            AND ExpiresAt > ?
        `,
        [sessionId, userId, new Date()],
      );

      // console.log("[SESSION RAW TIMING]", {
      //   totalMs: +(performance.now() - start).toFixed(2),
      // });

      return (result as ActiveSession[])[0];
    } catch (error: unknown) {
      logger.error(`Error in findActiveSession: ${String(error)}`);

      throw error;
    }
  }
  // static async findActiveSession(
  //   sessionId: string,
  //   userId: number,
  // ): Promise<ActiveSession | undefined> {
  //   try {
  //     const builder = db
  //       .withSchema("dbo")
  //       .table("Tx_UserSession")
  //       .select(["Id as id", "UserId as userId"])
  //       .where("Id", sessionId)
  //       .where("UserId", userId)
  //       .whereNull("RevokedAt")
  //       .where("ExpiresAt", ">", getToday("yyyy-mm-dd hh:ii:ss"))
  //       .first();
      
  //     const result = await this.query(builder, 'debug');

  //     return (result as ActiveSession[])[0];
  //   } catch (error: unknown) {
  //     logger.error(`Error in findActiveSession: ${String(error)}`);

  //     throw error;
  //   }
  // }

  static async findActiveSessionByTokenHash(
    refreshTokenHash: string,
  ): Promise<IActiveUserSession | undefined> {
    try {
      const db = this.db;
      const result = await db
        .withSchema("dbo")
        .table("Tx_UserSession")
        .select([
          "Id as id",
          "UserId as userId",
          "CompanyId as companyId",
          "RememberMe as rememberMe",
          "ExpiresAt as expiresAt",
        ])
        .where("RefreshTokenHash", refreshTokenHash)
        .whereNull("RevokedAt")
        .where("ExpiresAt", ">", getToday("yyyy-mm-dd hh:ii:ss"))
        .first();

      return result as IActiveUserSession | undefined;
    } catch (error: unknown) {
      logger.error(`Error in findActiveSessionByTokenHash: ${String(error)}`);

      throw error;
    }
  }

  static async findById(userId: number): Promise<IUser | undefined> {
    try {
      const db = this.db;
      const result = await db
        .fromRaw("[APPSRV].[PKAP].dbo.master_users")
        .select([
          "id",
          "fullname",
          "username",

          db.raw(`
            RTRIM([password]) AS [password]
          `),

          db.raw(
            `
              CAST(
                CASE
                  WHEN LOWER(
                    LTRIM(RTRIM(statuskar))
                  ) = ?
                    THEN 1
                  ELSE 0
                END
                AS BIT
              ) AS isActive
            `,
            ["active"],
          ),
        ])
        .where("id", userId)
        .first();

      return result as IUser | undefined;
    } catch (error: unknown) {
      logger.error(`Error in findById: ${String(error)}`);

      throw error;
    }
  }

  static async rotateRefreshToken(
    sessionId: string,
    currentTokenHash: string,
    newTokenHash: string,
    companyId: typeCompany,
    trx: Knex.Transaction,
  ): Promise<number> {
    try {
      const affectedRows = await trx
        .withSchema("dbo")
        .table("Tx_UserSession")
        .where("Id", sessionId)
        .where("RefreshTokenHash", currentTokenHash)
        .whereNull("RevokedAt")
        .where("ExpiresAt", ">", trx.fn.now())
        .update({
          RefreshTokenHash: newTokenHash,
          CompanyId: companyId,
          LastUsedAt: trx.fn.now(),
        });

      return Number(affectedRows);
    } catch (error: unknown) {
      logger.error(`Error in rotateRefreshToken: ${String(error)}`);

      throw error;
    }
  }
}

export default AuthModel;
