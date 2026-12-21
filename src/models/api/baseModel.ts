import { db } from "../../config/db.js";   
import { format } from "sql-formatter"; 
import type { Knex } from "knex"; 
import {env}  from "../../config/env.js";
import { companyIdType, ISummaryCount, ISummaryVolume } from "../../types/base.js";
import logger from "../../config/logger.js";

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
  
  static async countSummaryDoc(
    companyId: companyIdType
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
  
  static async volumeSummary(companyId: companyIdType) : Promise<ISummaryVolume[]|[]> {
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
      logger.error(`Error in countSummaryDo: ${error}`);
      return [];
    } 
  }
}


export default baseModel
