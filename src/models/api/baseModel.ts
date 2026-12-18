import { db } from "../../config/db.js";   
import { format } from "sql-formatter"; 
import type { Knex } from "knex"; 
import {env}  from "../../config/env.js";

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

   
 

}


export default baseModel
