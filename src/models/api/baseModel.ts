import { db } from "../../config/db.js";   
import { format } from "sql-formatter"; 
import type { Knex } from "knex"; 
import {env}  from "../../config/env.js";
import { typeCompany, IDocumentStatus, ISummaryCount, ISummaryVolume, ICompany, IDocumentLatest } from "../../types/base.js";
import logger from "../../config/logger.js";
import { getToday } from "../../helper/date-helper.js";
import { chunkArray, sleep } from "../../helper/app-helper.js";

interface SqlServerRequest {
  on(event: 'row', listener: (columns: { metadata: { colName: string }; value: unknown }[]) => void): void;
}

interface SqlServerConnection {
  execSql(request: SqlServerRequest): void;
  cancel(): void;
}

interface SqlServerClient extends Knex.Client {
  _makeRequest(query: Knex.SqlNative, callback: (error: Error | null) => void): SqlServerRequest;
  _assignBindings(request: SqlServerRequest, bindings: readonly unknown[]): void;
}
 
class baseModel {
  protected static documentSearchPattern(search: string): string {
    const pattern = search.replace(/[~%_\[]/g, '~$&').replace(/\*/g, '%');
    return search.includes('*') ? pattern : `%${pattern}%`;
  }

  protected static async queryDocumentList<Row>(
    query: Knex.QueryBuilder | Knex.Raw,
    signal?: AbortSignal,
    debug = 'nodebug',
  ): Promise<Row[]> {
    if (!signal) return this.query<Row[]>(query, debug);

    signal.throwIfAborted();
    const client = this.db.client as SqlServerClient;
    const compiled = query.toSQL();
    this.logDebugSql(compiled, debug);
    const sql = compiled.toNative();
    const connection: SqlServerConnection = await client.acquireConnection();

    try {
      signal.throwIfAborted();
      const cancel = () => connection.cancel();
      try {
        return await new Promise<Row[]>((resolve, reject) => {
          const rows: Row[] = [];
          // Use Knex's MSSQL bindings and hold the pooled connection until Tedious completes.
          const request = client._makeRequest(sql, (error) => {
            if (error) reject(error);
            else resolve(rows);
          });
          request.on('row', (columns) => {
            rows.push(Object.fromEntries(columns.map(({ metadata, value }) => [metadata.colName, value])) as Row);
          });
          client._assignBindings(request, sql.bindings);
          signal.addEventListener('abort', cancel, { once: true });
          connection.execSql(request);
        });
      } finally {
        signal.removeEventListener('abort', cancel);
      }
    } finally {
      await client.releaseConnection(connection);
    }
  }

  // protected static TB_DN = env.TB_DN ?? "r_dn_coldspace";
  // protected static TB_GRPO = env.TB_GRPO ?? "r_grpo_coldspace";
  protected static DB_SAP  = env.DB_SAP ?? "pandurasa_live";
  protected static TB_STO  = env.TB_STO ?? "r_sto_coldspace";
  protected static TB_DO  = env.TB_DO ?? "r_do_coldspace_dev";
  protected static TB_ASN  = env.TB_ASN ?? "r_asn_coldspace";
  protected static TB_PO  = env.TB_PO ?? "r_po_coldspace_dev";
  protected static TB_GR  = env.TB_GR ?? "r_grpo_coldspace";
  protected static TB_DN  = env.TB_DN ?? "r_dn_coldspace";
  private static NODE_ENV = env.NODE_ENV;
  protected static db = db;

  protected static async replaceLocalDocuments<Result>({
    table,
    company,
    keys,
    rows,
    returning,
    removal,
    beforeCommit,
  }: {
    table: string;
    company: typeCompany;
    keys: Record<string, string | number>[];
    rows: object[];
    returning: string[];
    removal: 'delete' | 'cancel';
    beforeCommit?: (trx: Knex.Transaction) => Promise<void>;
  }): Promise<Result[]> {
    const chunks = chunkArray(rows, 10);
    const maxRetries = 3;

    for (let retries = 0; ; retries++) {
      try {
        return await this.db.transaction(async (trx) => {
          if (keys.length) {
            const previous = trx(table)
              .where('COMPANY_ID', company)
              .andWhere(function () {
                for (const key of keys) this.orWhere(key);
              });

            if (removal === 'delete') await previous.del();
            else await previous.update({ is_cancel: 1 });
          }

          const inserted: Result[] = [];
          for (const chunk of chunks) {
            const result = await trx(table).insert(chunk).returning(returning);
            inserted.push(...result);
          }
          await beforeCommit?.(trx);
          return inserted;
        });
      } catch (error: unknown) {
        const sqlError = error as { number?: number; originalError?: { number?: number } } | null;
        const isDeadlock = sqlError?.number === 1205 || sqlError?.originalError?.number === 1205;
        if (!isDeadlock || retries >= maxRetries) throw error;

        const delayMs = 250 * 2 ** retries + Math.floor(Math.random() * 250);
        logger.warn({ table, company, retry: retries + 1, delayMs }, 'Retrying document replacement after SQL Server deadlock');
        await sleep(delayMs);
      }
    }
  }


  private static formatDebugSql(
    sql: string,
    bindings: readonly unknown[],
  ): string {
    let index = 0;

    const sqlWithBindings = sql.replace(/\?/g, () => {
      const value = bindings[index++];

      if (value === null || value === undefined) {
        return "NULL";
      }

      if (typeof value === "number" || typeof value === "bigint") {
        return String(value);
      }

      if (typeof value === "boolean") {
        return value ? "1" : "0";
      }

      const escaped = String(value).replace(/'/g, "''");

      return `'${escaped}'`;
    });
    
    return format(sqlWithBindings, {
      language: "tsql",
    });
  }

  private static logDebugSql(sql: Knex.Sql, debug: string): void {
    if (String(debug) === 'debug' && this.NODE_ENV === 'development') {
      console.log(this.formatDebugSql(sql.sql, sql.bindings));
    }
  }

  protected static async query<T = any>(
    query: Knex.QueryBuilder | Knex.Raw,
    debug = 'nodebug',
  ): Promise<T> {
    if (String(debug) === 'debug' && this.NODE_ENV === 'development') {
      this.logDebugSql(query.toSQL(), debug);
    }

    return await query as T;
  }

  static async getCompany(
    companyId?: string,
    signal?: AbortSignal
  ): Promise<ICompany | ICompany[] | undefined> {
    const builder = db("WMS.dbo.M_Company")
    .select([
      "Client as name",
      "Company_Id as companyId",
      "Database as dbName",
      "IsActive as isActive"
    ])
    .where("IsActive", 1)
    .modify((qb) => {
      if (companyId !== undefined) {
        qb.where("Company_Id", companyId.trim())
      }
    });

    if (companyId !== undefined) {
      return (await this.queryDocumentList<ICompany>(builder.limit(1), signal))[0];
    }

    return this.queryDocumentList<ICompany>(builder, signal);
  }
  
  static async countSummaryDoc(
    companyId: typeCompany
  ) : Promise<ISummaryCount[]|[]> { 
    try {  
      const builder = db.raw(`
      SELECT
          COUNT(DISTINCT CASE WHEN CAST(created_at AS date) = CAST(GETDATE() AS date) THEN CONCAT(PO_NO, '|', SERIES) END) AS today,
          COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -7, GETDATE()) AS date) THEN CONCAT(PO_NO, '|', SERIES) END) AS last7Days,
          COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -30, GETDATE()) AS date) THEN CONCAT(PO_NO, '|', SERIES) END) AS last30Days,
          'PO' typeDoc
      FROM ?? 
      WHERE COMPANY_ID = ?
        AND is_success = 1
        AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)   
        AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
        
      union all

      SELECT
        COUNT(DISTINCT CASE WHEN CAST(created_at AS date) = CAST(GETDATE() AS date) THEN CONCAT(DO_NO, '|', ORDER_TYPE) END) AS today,
        COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -7, GETDATE()) AS date) THEN CONCAT(DO_NO, '|', ORDER_TYPE) END) AS last7Days,
        COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -30, GETDATE()) AS date) THEN CONCAT(DO_NO, '|', ORDER_TYPE) END) AS last30Days,
        'DO' typeDoc
      FROM ??
      WHERE COMPANY_ID = ?
        AND is_cancel = 0
        AND is_success = 1
        AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)   
        AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
        
      union all

      SELECT
        COUNT(DISTINCT CASE WHEN CAST(created_at AS date) = CAST(GETDATE() AS date) THEN CONCAT(STO_NO, '|', SERIES) END) AS today,
        COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -7, GETDATE()) AS date) THEN CONCAT(STO_NO, '|', SERIES) END) AS last7Days,
        COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -30, GETDATE()) AS date) THEN CONCAT(STO_NO, '|', SERIES) END) AS last30Days,
        'STO' typeDoc
      FROM ??
      WHERE COMPANY_ID = ?
        AND is_cancel = 0
        AND is_success = 1
        AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)   
        AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))

      union all

      SELECT
        COUNT(DISTINCT CASE WHEN CAST(created_at AS date) = CAST(GETDATE() AS date) THEN CONCAT(ASN_DOC_NO, '|', SERIES) END) AS today,
        COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -7, GETDATE()) AS date) THEN CONCAT(ASN_DOC_NO, '|', SERIES) END) AS last7Days,
        COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -30, GETDATE()) AS date) THEN CONCAT(ASN_DOC_NO, '|', SERIES) END) AS last30Days,
        'ASN' typeDoc
      FROM ??
      WHERE COMPANY_ID = ?
        AND is_success = 1
        AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)   
        AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)) 
      `, [
        this.TB_PO, companyId,
        this.TB_DO, companyId,
        this.TB_STO, companyId,
        this.TB_ASN, companyId
      ]);

      const result = await this.query(builder);
        
      return result as ISummaryCount[];
    } catch (error: unknown) { 
      logger.error(`Error in countSummaryDoc: ${error}`);
      return [];
    }  
  }
  
  static async volumeSummary(companyId: typeCompany) : Promise<ISummaryVolume[]|[]> {
    try {
      const db      = this.db;
      const builder = db.raw(`
        SELECT
            CAST(created_at AS DATE) AS uploadDate,
            COUNT(DISTINCT CONCAT(PO_NO, '|', SERIES)) AS totalDoc, 
          'PO' typeDoc
        FROM ??
        WHERE COMPANY_ID = ? 
            AND is_success = 1
            AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)   
            AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
        GROUP BY CAST(created_at AS DATE)
          
        union all

        SELECT
            CAST(created_at AS DATE) AS uploadDate,
            COUNT(DISTINCT CONCAT(DO_NO, '|', ORDER_TYPE, '|', SERIES)) AS totalDoc, 
          'DO' typeDoc
        FROM ??
        WHERE COMPANY_ID = ?
            AND is_cancel = 0
            AND is_success = 1
            AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)   
            AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
        GROUP BY CAST(created_at AS DATE)
          
        union all

        SELECT
            CAST(created_at AS DATE) AS uploadDate,
            COUNT(DISTINCT CONCAT(STO_NO, '|', SERIES)) AS totalDoc, 
          'STO' typeDoc
        FROM ??
        WHERE COMPANY_ID = ?
            AND is_cancel = 0
            AND is_success = 1
            AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)   
            AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
        GROUP BY CAST(created_at AS DATE)

        union all

        SELECT
            CAST(created_at AS DATE) AS uploadDate,
            COUNT(DISTINCT CONCAT(ASN_DOC_NO,'|',ASN_TYPE, '|', SERIES)) AS totalDoc, 
          'ASN' typeDoc
        FROM ??
        WHERE COMPANY_ID = ?
            AND is_success = 1
            AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)   
            AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
        GROUP BY CAST(created_at AS DATE)
      `, [
        this.TB_PO, companyId,
        this.TB_DO, companyId,
        this.TB_STO, companyId,
        this.TB_ASN, companyId
      ]);

      const result = await this.query(builder);
      
      return result as ISummaryVolume[];
    } catch (error: unknown) { 
      logger.error(`Error in volumeSummary: ${error}`);
      return [];
    } 
  }
 
  static async documentDoStatus(companyId: typeCompany) : Promise<IDocumentStatus> {
    try {
      const db      = this.db;
      const builder = db.raw(`
        WITH DO AS (
          SELECT DO_NO, ORDER_TYPE, SERIES, MIN(created_at) AS created_at, COMPANY_ID
          FROM ?? WITH (NOLOCK)
          WHERE COMPANY_ID = ?
            AND is_cancel = 0
            AND is_success = 1
            AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
            AND created_at < DATEADD(MONTH, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
          GROUP BY DO_NO, ORDER_TYPE, SERIES, COMPANY_ID
        ),
        DN AS (
            SELECT t1.DO_NO, t1.ORDER_TYPE, t1.SERIES, t1.COMPANY_ID, MAX(CASE WHEN t1.jo_status = 3 THEN 1 ELSE 0 END) AS isPost
            FROM ?? t1 WITH (NOLOCK) 
          INNER JOIN DO on t1.DO_NO = DO.DO_NO AND t1.ORDER_TYPE = DO.ORDER_TYPE AND t1.SERIES = DO.SERIES AND t1.COMPANY_ID = DO.COMPANY_ID
            WHERE t1.COMPANY_ID = ?
            GROUP BY t1.DO_NO, t1.ORDER_TYPE, t1.SERIES, t1.COMPANY_ID
        )
        SELECT
          TOP 1
          SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END) AS todayDoc,
          SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) AND n.DO_NO IS NOT NULL THEN 1 ELSE 0 END) AS todayDocDn,
          0 AS todayDocGr,
          SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) AND n.isPost = 1 THEN 1 ELSE 0 END) AS todayDocDnPost,
          0 AS todayDocGrPost,
          SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) THEN 1 ELSE 0 END) AS last7DaysDoc,
          SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) AND n.DO_NO IS NOT NULL THEN 1 ELSE 0 END) AS last7DaysDocDn,
          0 AS last7DaysDocGr,
          SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) AND n.isPost = 1 THEN 1 ELSE 0 END) AS last7DaysDocDnPost,
          0 AS last7DaysDocGrPost,
          SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) THEN 1 ELSE 0 END) AS last30DaysDoc,
          SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) AND n.DO_NO IS NOT NULL THEN 1 ELSE 0 END) AS last30DaysDocDn,
          0 AS last30DaysDocGr,
          SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) AND n.isPost = 1 THEN 1 ELSE 0 END) AS last30DaysDocDnPost,
          0 AS last30DaysDocGrPost,
          'do' AS typeDoc
        FROM DO d
        LEFT JOIN DN n ON n.DO_NO = d.DO_NO AND n.ORDER_TYPE = d.ORDER_TYPE AND n.SERIES = d.SERIES;  
      `, [
        this.TB_DO, companyId,
        this.TB_DN, companyId
      ]);

      const result = await this.query(builder);
      
      return result[0] as IDocumentStatus;
    } catch (error: unknown) { 
      logger.error(`Error in documentDoStatus: ${error}`);
      return { 
        todayDoc: 0,
        todayDocDn: 0,
        todayDocGr: 0,
        todayDocDnPost: 0,
        todayDocGrPost: 0,
        last7DaysDoc: 0,
        last7DaysDocDn: 0,
        last7DaysDocGr: 0,
        last7DaysDocDnPost: 0,
        last7DaysDocGrPost: 0,
        last30DaysDoc: 0,
        last30DaysDocDn: 0,
        last30DaysDocGr: 0,
        last30DaysDocDnPost: 0,
        last30DaysDocGrPost: 0,
        typeDoc: 'do'
      }
    } 
  }

  static async documentPoStatus(companyId: typeCompany) : Promise<IDocumentStatus> {
    try {
      const db      = this.db;
      const builder = db.raw(`
        WITH PO AS (
          SELECT PO_NO, PO_TYPE, SERIES, MIN(created_at) AS created_at, COMPANY_ID
          FROM ?? WITH (NOLOCK)
          WHERE COMPANY_ID = ?
          AND is_success = 1
          AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
          AND created_at < DATEADD(MONTH, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
          GROUP BY PO_NO, PO_TYPE, SERIES, COMPANY_ID
        ),
        GR AS (
          SELECT t1.PO_NO, t1.TRK_TYPE, t1.SERIES, t1.COMPANY_ID, MAX(CASE WHEN t1.jo_status = 3 THEN 1 ELSE 0 END) AS isPost
          FROM ?? t1 WITH (NOLOCK) 
          INNER JOIN PO on t1.PO_NO = PO.PO_NO AND t1.TRK_TYPE = PO.PO_TYPE AND t1.SERIES = PO.SERIES AND t1.COMPANY_ID = PO.COMPANY_ID
          WHERE t1.COMPANY_ID = ?
          GROUP BY t1.PO_NO, t1.TRK_TYPE, t1.SERIES, t1.COMPANY_ID
        )
        SELECT
          SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END) AS todayDoc,
          0 AS todayDocDn,
          SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) AND n.PO_NO IS NOT NULL THEN 1 ELSE 0 END) AS todayDocGr,
          0 AS todayDocDnPost,
          SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) AND n.isPost = 1 THEN 1 ELSE 0 END) AS todayDocGrPost,
          SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) THEN 1 ELSE 0 END) AS last7DaysDoc,
          0 AS last7DaysDocDn,
          SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) AND n.PO_NO IS NOT NULL THEN 1 ELSE 0 END) AS last7DaysDocGr,
          0 AS last7DaysDocDnPost,
          SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) AND n.isPost = 1 THEN 1 ELSE 0 END) AS last7DaysDocGrPost,
          SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) THEN 1 ELSE 0 END) AS last30DaysDoc,
          0 AS last30DaysDocDn,
          SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) AND n.PO_NO IS NOT NULL THEN 1 ELSE 0 END) AS last30DaysDocGr,
          0 AS last30DaysDocDnPost,
          SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) AND n.isPost = 1 THEN 1 ELSE 0 END) AS last30DaysDocGrPost,
          'po' AS typeDoc
        FROM PO d
        LEFT JOIN GR n ON n.PO_NO = d.PO_NO AND n.TRK_TYPE = d.PO_TYPE AND n.SERIES = d.SERIES;
      `, [
        this.TB_PO, companyId,
        this.TB_GR, companyId
      ]);

      const result = await this.query(builder);
      
      return result[0] as IDocumentStatus;
    } catch (error: unknown) { 
      logger.error(`Error in documentPoStatus: ${error}`);
      return { 
        todayDoc: 0,
        todayDocDn: 0,
        todayDocGr: 0,
        todayDocDnPost: 0,
        todayDocGrPost: 0,
        last7DaysDoc: 0,
        last7DaysDocDn: 0,
        last7DaysDocGr: 0,
        last7DaysDocDnPost: 0,
        last7DaysDocGrPost: 0,
        last30DaysDoc: 0,
        last30DaysDocDn: 0,
        last30DaysDocGr: 0,
        last30DaysDocDnPost: 0,
        last30DaysDocGrPost: 0,
        typeDoc: 'po'
      }
    } 
  }

  static async documentStoStatus(companyId: typeCompany) : Promise<IDocumentStatus> {
    try {
      const db      = this.db;
      const builder = db.raw(`
      WITH STO AS (
        SELECT STO_NO, 'N-STO' STO_TYPE, SERIES, MIN(created_at) AS created_at, COMPANY_ID
        FROM ?? WITH (NOLOCK)
        WHERE COMPANY_ID = ?
        AND is_cancel = 0
          AND is_success = 1
          AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
          AND created_at < DATEADD(MONTH, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
        GROUP BY STO_NO, SERIES, COMPANY_ID
      ),
      DN AS (
        SELECT t1.DO_NO, t1.ORDER_TYPE, t1.SERIES, t1.COMPANY_ID, MAX(CASE WHEN t1.jo_status = 3 THEN 1 ELSE 0 END) AS isPost
        FROM ?? t1 WITH (NOLOCK) 
        INNER JOIN STO on t1.DO_NO = STO.STO_NO  AND t1.ORDER_TYPE = STO.STO_TYPE AND t1.SERIES = STO.SERIES AND t1.COMPANY_ID = STO.COMPANY_ID
        WHERE t1.COMPANY_ID = ?
        GROUP BY t1.DO_NO, t1.ORDER_TYPE, t1.SERIES, t1.COMPANY_ID
      ),
      GR AS (
        SELECT t1.PO_NO, t1.TRK_TYPE, t1.SERIES, t1.COMPANY_ID, MAX(CASE WHEN t1.jo_status = 3 THEN 1 ELSE 0 END) AS isPost
        FROM ?? t1 WITH (NOLOCK) 
        INNER JOIN STO on t1.PO_NO = STO.STO_NO AND t1.TRK_TYPE = STO.STO_TYPE AND t1.SERIES = STO.SERIES AND t1.COMPANY_ID = STO.COMPANY_ID
        WHERE t1.COMPANY_ID = ?
        GROUP BY t1.PO_NO, t1.TRK_TYPE, t1.SERIES, t1.COMPANY_ID
      )
      SELECT
        SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END) AS todayDoc,
        SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) AND n.DO_NO IS NOT NULL THEN 1 ELSE 0 END) AS todayDocDn,
        SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) AND g.PO_NO IS NOT NULL THEN 1 ELSE 0 END) AS todayDocGr, 
        SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) AND n.isPost = 1 THEN 1 ELSE 0 END) AS todayDocDnPost,
        SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) AND g.isPost = 1 THEN 1 ELSE 0 END) AS todayDocGrPost,
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) THEN 1 ELSE 0 END) AS last7DaysDoc, 
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) AND n.DO_NO IS NOT NULL THEN 1 ELSE 0 END) AS last7DaysDocDn,
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) AND g.PO_NO IS NOT NULL THEN 1 ELSE 0 END) AS last7DaysDocGr, 
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) AND n.isPost = 1 THEN 1 ELSE 0 END) AS last7DaysDocDnPost,
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) AND g.isPost = 1 THEN 1 ELSE 0 END) AS last7DaysDocGrPost,
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) THEN 1 ELSE 0 END) AS last30DaysDoc, 
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) AND n.DO_NO IS NOT NULL THEN 1 ELSE 0 END) AS last30DaysDocDn,
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) AND g.PO_NO IS NOT NULL THEN 1 ELSE 0 END) AS last30DaysDocGr, 
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) AND n.isPost = 1 THEN 1 ELSE 0 END) AS last30DaysDocDnPost,
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) AND g.isPost = 1 THEN 1 ELSE 0 END) AS last30DaysDocGrPost, 
        'sto' AS typeDoc
      FROM STO d
      LEFT JOIN DN n ON n.DO_NO = d.STO_NO AND n.ORDER_TYPE = d.STO_TYPE AND n.SERIES = d.SERIES
      LEFT JOIN GR g ON g.PO_NO = d.STO_NO AND g.TRK_TYPE = d.STO_TYPE AND g.SERIES = d.SERIES`, [
        this.TB_STO, companyId,
        this.TB_DN, companyId,
        this.TB_GR, companyId
      ]);

      const result = await this.query(builder);
      
      return result[0] as IDocumentStatus;
    } catch (error: unknown) { 
      logger.error(`Error in documentStoStatus: ${error}`);
      return { 
        todayDoc: 0,
        todayDocDn: 0,
        todayDocGr: 0,
        todayDocDnPost: 0,
        todayDocGrPost: 0,
        last7DaysDoc: 0,
        last7DaysDocDn: 0,
        last7DaysDocGr: 0,
        last7DaysDocDnPost: 0,
        last7DaysDocGrPost: 0,
        last30DaysDoc: 0,
        last30DaysDocDn: 0,
        last30DaysDocGr: 0,
        last30DaysDocDnPost: 0,
        last30DaysDocGrPost: 0,
        typeDoc: 'sto'
      }
    } 
  }

  static async documentAsnStatus(companyId: typeCompany) : Promise<IDocumentStatus> {
    try {
      const db      = this.db;
      const builder = db.raw(`
      WITH ASN AS (
        SELECT ASN_DOC_NO, ASN_TYPE, SERIES, MIN(created_at) AS created_at, COMPANY_ID
        FROM ?? WITH (NOLOCK)
        WHERE COMPANY_ID = ?
        AND is_success = 1
        AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
        AND created_at < DATEADD(MONTH, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
        GROUP BY ASN_DOC_NO, ASN_TYPE, SERIES, COMPANY_ID
      ),
      GR AS (
        SELECT t1.PO_NO, t1.TRK_TYPE, t1.SERIES, t1.COMPANY_ID, MAX(CASE WHEN t1.jo_status = 3 THEN 1 ELSE 0 END) AS isPost
        FROM ?? t1 WITH (NOLOCK) 
        INNER JOIN ASN on t1.PO_NO = ASN.ASN_DOC_NO AND t1.TRK_TYPE = ASN.ASN_TYPE AND t1.SERIES = ASN.SERIES AND t1.COMPANY_ID = ASN.COMPANY_ID
        WHERE t1.COMPANY_ID = ?
        GROUP BY t1.PO_NO, t1.TRK_TYPE, t1.SERIES, t1.COMPANY_ID
      )
      SELECT
        SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END) AS todayDoc,
        0 AS todayDocDn,
        SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) AND n.PO_NO IS NOT NULL THEN 1 ELSE 0 END) AS todayDocGr,
        0 AS todayDocDnPost,
        SUM(CASE WHEN d.created_at >= CAST(GETDATE() AS DATE) AND n.isPost = 1 THEN 1 ELSE 0 END) AS todayDocGrPost,
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) THEN 1 ELSE 0 END) AS last7DaysDoc,
        0 AS last7DaysDocDn,
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) AND n.PO_NO IS NOT NULL THEN 1 ELSE 0 END) AS last7DaysDocGr,
        0 AS last7DaysDocDnPost,
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -7, GETDATE()) AS DATE) AND n.isPost = 1 THEN 1 ELSE 0 END) AS last7DaysDocGrPost,
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) THEN 1 ELSE 0 END) AS last30DaysDoc,
        0 AS last30DaysDocDn,
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) AND n.PO_NO IS NOT NULL THEN 1 ELSE 0 END) AS last30DaysDocGr,
        0 AS last30DaysDocDnPost,
        SUM(CASE WHEN d.created_at >= CAST(DATEADD(day, -30, GETDATE()) AS DATE) AND n.isPost = 1 THEN 1 ELSE 0 END) AS last30DaysDocGrPost, 
        'asn' AS typeDoc
      FROM ASN d
      LEFT JOIN GR n ON n.PO_NO = d.ASN_DOC_NO AND n.TRK_TYPE = d.ASN_TYPE AND n.SERIES = d.SERIES;`, [
        this.TB_ASN, companyId, 
        this.TB_GR, companyId
      ]);

      const result = await this.query(builder);
      
      return result[0] as IDocumentStatus;
    } catch (error: unknown) { 
      logger.error(`Error in documentAsnoStatus: ${error}`);
      return { 
        todayDoc: 0,
        todayDocDn: 0,
        todayDocGr: 0,
        todayDocDnPost: 0,
        todayDocGrPost: 0,
        last7DaysDoc: 0,
        last7DaysDocDn: 0,
        last7DaysDocGr: 0,
        last7DaysDocDnPost: 0,
        last7DaysDocGrPost: 0,
        last30DaysDoc: 0,
        last30DaysDocDn: 0,
        last30DaysDocGr: 0,
        last30DaysDocDnPost: 0,
        last30DaysDocGrPost: 0,
        typeDoc: 'asn'
      }
    } 
  }
 
  static async documentLates(companyId: typeCompany) : Promise<IDocumentLatest[]|[]> {
    try {
      const db      = this.db;
      const builder = db.raw(`
      SELECT top 5 docType, docNum, trkType,   
        case 
          when is_new_outlet = 1 then 'Waiting Upload Outlet'
          when is_new_sku = 1 then 'Waiting Upload Sku'
          when is_success = 2 then 'Failed'
          when is_success = 1 then 'Success'
        else 'Waiting' end uploadStatus,
        uploadAt
        FROM (
          SELECT 
            'po' AS docType,
            PO_NO AS docNum,
            PO_TYPE AS trkType,
            0 AS is_new_outlet,
            MAX(is_new_sku) AS is_new_sku,
            MAX(is_success) AS is_success,
            MAX(created_at) AS uploadAt
          FROM ??
          WHERE COMPANY_ID = ? AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
          AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
          GROUP BY PO_NO, PO_TYPE

          UNION ALL

          SELECT 
            'do' AS docType,
            DO_NO AS docNum,
            ORDER_TYPE AS trkType,
            MAX(is_new_outlet) AS is_new_outlet,
            MAX(is_new_sku) AS is_new_sku,
            MAX(is_success) AS is_success,
            MAX(created_at) AS uploadAt 
          FROM ??
          WHERE COMPANY_ID = ? AND is_cancel = 0
            AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
            AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
          GROUP BY DO_NO, ORDER_TYPE

          UNION ALL
          
          SELECT 
            'sto' AS docType,
            STO_NO AS docNum,
            'N-STO' AS trkType,
            0 AS is_new_outlet,
            0 AS is_new_sku,
            MAX(is_success) AS is_success,
            MAX(created_at) AS uploadAt 
          FROM ??
          WHERE COMPANY_ID = ? AND is_cancel = 0
            AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
            AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
          GROUP BY STO_NO, SERIES
 
          UNION ALL
          
          SELECT 
            'asn' AS docType,
            ASN_DOC_NO AS docNum,
            ASN_TYPE AS trkType,
            0 AS is_new_outlet,
            0 AS is_new_sku,
            MAX(is_success) AS is_success,
            MAX(created_at) AS uploadAt 
          FROM ??
          WHERE COMPANY_ID = ? AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
            AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1))
          GROUP BY ASN_DOC_NO,ASN_TYPE, SERIES

        ) AS x
        ORDER BY uploadAt DESC;
      
      `, [
        this.TB_PO, companyId, 
        this.TB_DO, companyId, 
        this.TB_STO, companyId, 
        this.TB_ASN, companyId,  
      ]);

      const result = await this.query(builder); 
      return result.map((item: IDocumentLatest) => ({
        ...item,
        uploadTime: getToday('hh:ii', item.uploadAt)
      })) as IDocumentLatest[];
    } catch (error: unknown) { 
      logger.error(`Error in documentAsnoStatus: ${error}`);
      return [];
    } 
  }
}


export default baseModel
