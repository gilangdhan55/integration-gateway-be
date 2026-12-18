import BaseModel from './baseModel.js';
import logger from '../../config/logger.js';
import type { LoadStoPayload } from '../../schemas/global.schema.js';
import type { HeaderStoDocument, IAffectedInsertStoLocal, ILoadStoDocuments, ILocalSto, IStoColdspace, IStolocalKeyDelete, IStoValidationDoc, StoDetailBatch, StoDetailItem, StoDocument } from '../../types/sto.js';
import { companyDbType, companyIdType, docUploadPayload, ISummaryCount, trkTypeDocType } from '../../types/base.js';
import { execDo } from '../../helper/db-helper.js';
import { AppError } from '../../utils/AppError.js';

class StoModel extends BaseModel {
  static async loadListSto(
    options: LoadStoPayload, 
    signal?: AbortSignal
  ): Promise<ILoadStoDocuments> {
    try {
      const db = this.db;
      const headers = this.stoHeaders(options.companyId);

      if (options.dateFrom) {
        headers.where('t1.STO_DATE', '>=', db.raw('CONVERT(date, ?, 23)', [options.dateFrom]));
      } else {
        headers.whereRaw('CAST(t1.STO_DATE AS date) > DATEADD(day, -30, GETDATE())');
      }
      if (options.dateTo) {
        headers.where('t1.STO_DATE', '<', db.raw('DATEADD(day, 1, CONVERT(date, ?, 23))', [options.dateTo]));
      } else {
        headers.whereRaw('CAST(t1.STO_DATE AS date) < GETDATE()');
      }

      const documents = this.stoDocuments();

      const source = db.with('sto', headers).from(documents.as('documents'));
      if (options.search) {
        const pattern = this.documentSearchPattern(options.search);
        source.where(function () {
          this.whereRaw("CONVERT(nvarchar(50), docNum) LIKE ? ESCAPE '~'", [pattern])
            .orWhereRaw("docDate LIKE ? ESCAPE '~'", [pattern])
            .orWhereRaw("CONVERT(char(10), stoDate, 23) LIKE ? ESCAPE '~'", [pattern])
            .orWhereRaw("series LIKE ? ESCAPE '~'", [pattern]);
        });
      }

      const { page = 1, limit = 10 } = options;
      const unpaged = options.page === undefined && options.limit === undefined;
      const sortColumns = {
        companyId: db.raw('(SELECT ?)', [options.companyId]),
        compCode: 'compCodeSupp',
        created_at: 'uploadAt',
        docDate: 'stoDate',
        docDelDate: 'deliveryDate',
      };
      const sortColumn = sortColumns[options.sortBy as keyof typeof sortColumns] ?? options.sortBy;
      const list = source.clone().select(
        'status', 'docNum', 'docDate', 'docDelDate', 'compCodeFrom', 'compCodeSupp', 'compDescFrom',
        'compCodeTo', 'compCodeRcv', 'compDescTo', 'remarks', 'series', 'need_dn_gr', 'uploadAt',
        'statusDn', 'statusGr',
      ).orderBy(sortColumn, options.sortOrder)
        .orderBy('docNum').orderBy('series').orderBy('compCodeSupp').orderBy('compCodeRcv')
        .orderBy('statusDn').orderBy('statusGr')
        .offset((page - 1) * limit).limit(limit);
      const count = source.clone().select(db.raw('COUNT_BIG(*) AS totalRecord'));

      const [data, counts] = await Promise.all([
        this.queryDocumentList<StoDocument>(list, signal),
        unpaged ? [] : this.queryDocumentList<{ totalRecord: number | string }>(count, signal),
      ]);
      const totalRecord = unpaged ? data.length : Number(counts[0].totalRecord);

      return {
        data, page, limit: unpaged ? data.length : limit, totalRecord,
        totalPage: Math.ceil(totalRecord / limit),
      };
    } catch (error: unknown) {
      if (!signal?.aborted) logger.error(`Error in load List STO: ${String(error)}`);
      throw error;
    }
  }
  
  static async checkExistDocSap( 
    company: companyDbType, 
    operator:  '='|'in'|'like'|'between', 
    docNum : string,  
    docNumTo: string | null
  ) : Promise<IStoValidationDoc[] | undefined> {
    try {
      const db      = this.db;

      const builder  =  db(db.raw(`[PKSRV-SAP].[${company}].DBO.OWTQ as T1 WITH (nolock)`))
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.NNM1 as T2 WITH (nolock)`), 'T1.Series', 'T2.Series')
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.WTQ1 as T3 WITH (nolock)`),'T1.DocEntry', 'T3.DocEntry')
      .distinct()
      .select([
        'T1.Docnum AS STO_NO',
        db.raw(`'NORMAL' as STO_TYPE`),
        'T3.LineNum as LINE_NO',
        db.raw('UPPER(T3.ItemCode) as SKU'),
        'T2.Seriesname AS SERIES'
      ])
      .modify((qb) => { 
        if(operator === 'in') {
          qb.whereIn('T1.DocNum', docNum.split(','));
        }else if(operator === 'between') {
          qb.whereBetween('T1.DocNum',[docNum, docNumTo]);
        } else {
          qb.where('T1.DocNum', docNum);
        }
      })
      .orderBy('T1.docNum', 'asc')

      const result  = await this.query(builder); 
      
      return result as IStoValidationDoc[];
    } catch (error: unknown) {
      logger.error(`Error in getPoDataSap : ${String(error)}`);
      throw error;
    }
  }

  static async getLocalStoData(
    docNums: Array<string | number>, 
    trkType: Array<'NORMAL'|'N-TY'>,
    series: Array<string>,
    company: companyIdType
  ) : Promise<ILocalSto[]> {  
    const db = this.db;  

    const query = db(`${this.TB_STO} as A`) 
    .distinct()
    .select([
      "A.STO_NO",
      "A.STO_TYPE",
      "A.LINE_NO",
      "A.SKU",
      "A.COMPANY_ID",
      "A.QTY",
      "A.name_file",
      "A.SERIES",
      "A.is_success",
      db.raw(`
      CASE
        WHEN ISNUMERIC(A.COMP_CODE_SUPP) = 1 AND ISNUMERIC(A.COMP_CODE_RCV) = 1 THEN 'between'
        WHEN ISNUMERIC(A.COMP_CODE_SUPP) = 0 AND ISNUMERIC(A.COMP_CODE_RCV) = 1 THEN 'need gr'
        WHEN ISNUMERIC(A.COMP_CODE_SUPP) = 1 AND ISNUMERIC(A.COMP_CODE_RCV) = 0 THEN 'need dn'
        ELSE 'uknown'
      END AS need_dn_gr`), 
      "B.jo_status as jo_status_dn",
      "B.ismatch as ismatch_dn",
      "C.jo_status as jo_status_gr",
      "C.ismatch as ismatch_gr"
    ])
    .leftJoin(this.db.raw(`${this.TB_DN} as B (NOLOCK)`), function () {
      this.on("A.STO_NO", "=", "B.DO_NO")
      .andOnVal("B.ORDER_TYPE", "=", "N-STO") 
      .andOn("A.SERIES", "=", "B.SERIES") 
    }) 
    .leftJoin(this.db.raw(`${this.TB_GR} as C (NOLOCK)`), function () {
      this.on("A.STO_NO", "=", "C.PO_NO")
      .andOnVal("C.TRK_TYPE", "=", "N-STO") 
      .andOn("A.SERIES", "=", "B.SERIES") 
    }) 
    .where("A.is_cancel", 0)
    .whereIn("A.STO_NO", docNums) 
    .andWhere("A.COMPANY_ID", company)
    .whereIn("A.STO_TYPE", trkType)
    .whereIn("A.SERIES", series)
    .orderBy("A.STO_NO", "asc");

    const result = await this.query(query);

    return result as ILocalSto[];
  }

  static async getStoDataSap(
    trkType: trkTypeDocType,
    company: companyDbType, 
    operator:  '='|'in'|'like'|'between', 
    docNum : string,  
    docNumTo: string | null
  ) : Promise<IStoColdspace[]|undefined> {
    try { 
      const db      = this.db;
      const execSp  = execDo(trkType, 'sto');
      
      if(!execSp) throw new AppError( `Unsupported transaction type: '${trkType}'. Only 'ITEM' is allowed for DO data retrieval.`, 400);

      const builder = db.raw(`EXEC ${execSp} @db= ? , @operator = ? , @docNum = ? , @docNumTo = ? `, [company, operator, docNum, docNumTo]);
      const result = await this.query(builder);
       
      return result as IStoColdspace[];
    } catch (error: unknown) {
      logger.error(`Error in getPoDataSap : ${String(error)}`);
      throw error;
    }
  }

  static async getStoCycleCount(
    StoNo: number | string, 
    type: string
  ) : Promise<number|null> {
    try {
      const db = this.db;

      const result = await db(this.TB_STO)
        .max('cylce_send as cylce_send')
        .where('STO_NO', StoNo)
        .where('STO_TYPE', type)
        .first();

      return result?.cylce_send ?? null;
    } catch (error: unknown) {
      logger.error(`Error in getPoDataSap : ${String(error)}`);
      throw error;
    }
  }

  static async deleteStoLocal(
    input: IStolocalKeyDelete[], 
    company: companyIdType
  ) {
    try {
      if (!input?.length) return 0;
      return await this.db(this.TB_STO)
        .where('COMPANY_ID', company)
        .andWhere(function () {
          for (const r of input) {
            this.orWhere(function () {
              this.where('STO_NO', r.STO_NO)
                .andWhere('STO_TYPE', r.STO_TYPE)
                .andWhere('COMP_CODE', r.COMP_CODE);
            });
          }
        })
        .update({ is_cancel: 1 });
    } catch (error: unknown) {
      console.error("Error running update cancel DO:", error);
      return null;
    }
  }
  
  static async insertStoLocal(
    data: IStoColdspace[]
  ): Promise<IAffectedInsertStoLocal[]|null> {
    try {
      const query = this.db(this.TB_STO).insert(data).returning(['id', 'COMPANY_ID' ,'STO_NO', 'STO_TYPE', 'STO_DATE', 'SERIES', 'SKU', 'COMPANY_ID']);

      return query;
    } catch (error: unknown) {
      console.error("Error running insert DO Log:", error);
      return null;
    } 
  }

  static async headerDocumentSto(input: docUploadPayload): Promise<HeaderStoDocument | undefined> {
    try {
      const db = this.db;
      const headers = this.stoHeaders(input.companyId)
        .where({ 't1.STO_NO': input.docNum, 't1.STO_TYPE': 'NORMAL' });
      if (input.series !== undefined) headers.where('t1.SERIES', input.series);

      const documents = this.stoDocuments()
        .joinRaw(`CROSS APPLY (
          SELECT STRING_AGG(note, ' | ') AS noteDn
          FROM ?? AS dn WITH (NOLOCK)
          WHERE dn.DO_NO = t1.docNum AND dn.ORDER_TYPE = 'n-sto'
          and dn.SERIES = t1.series
        ) AS x`, [this.TB_DN])
        .joinRaw(`CROSS APPLY (
          SELECT STRING_AGG(note_gilang, ' | ') AS noteGr
          FROM ?? AS gr WITH (NOLOCK)
          WHERE gr.PO_NO = t1.docNum AND gr.TRK_TYPE = 'n-sto'
          and gr.series = t1.series
        ) AS y`, [this.TB_GR])
        .select('x.noteDn as dn', 'y.noteGr as gr')
        .groupBy('x.noteDn', 'y.noteGr');

      const query = db.with('sto', headers).from(documents.as('documents'))
        .first(
          'status', 'docNum', 'docDate', 'docDelDate', 'compCodeFrom', 'compCodeSupp', 'compDescFrom',
          'compCodeTo', 'compCodeRcv', 'compDescTo', 'remarks', 'series', 'need_dn_gr', 'uploadAt',
          'statusDn', 'statusGr', 'dn', 'gr',
        )
        .orderBy('uploadAt', 'desc');

      type HeaderRow = Omit<HeaderStoDocument, 'note_error'> & HeaderStoDocument['note_error'];
      const result = await this.query<HeaderRow | undefined>(query);
      if (!result) return undefined;

      const { dn, gr, ...header } = result;
      return { ...header, note_error: { dn: dn || null, gr: gr || null } };
    } catch (error: unknown) {
      logger.error(`Error in headerDocumentSto: ${String(error)}`);
      throw error;
    }
  }

  private static stoHeaders(companyId: companyIdType) {
    const db = this.db;
    return db.from(db.raw('?? AS t1 WITH (NOLOCK)', [this.TB_STO]))
      .select([
        db.raw(`CASE t1.is_success WHEN 2 THEN 'Failed' WHEN 1 THEN 'Success' ELSE 'Waiting' END AS status`),
        't1.STO_NO as docNum', 't1.STO_DATE as stoDate', 't1.DEL_DATE as deliveryDate',
        't1.FromWhsCod as compCodeFrom', 't1.COMP_CODE_SUPP as compCodeSupp',
        't1.COMP_CODE_SUPP_DESC as compDescFrom', 't1.WhsCode as compCodeTo',
        't1.COMP_CODE_RCV as compCodeRcv', 't1.COMP_CODE_RCV_DESC as compDescTo',
        't1.GENCOMM as remarks', 't1.SERIES as series',
        db.raw(`CASE
          WHEN ISNUMERIC(t1.COMP_CODE_SUPP) = 1 AND ISNUMERIC(t1.COMP_CODE_RCV) = 1 THEN 'between'
          WHEN ISNUMERIC(t1.COMP_CODE_SUPP) = 0 AND ISNUMERIC(t1.COMP_CODE_RCV) = 1 THEN 'need gr'
          WHEN ISNUMERIC(t1.COMP_CODE_SUPP) = 1 AND ISNUMERIC(t1.COMP_CODE_RCV) = 0 THEN 'need dn'
          ELSE 'uknown'
        END AS need_dn_gr`),
      ])
      .max('t1.created_at as uploadAt')
      .where({ 't1.is_cancel': 0, 't1.COMPANY_ID': companyId })
      .groupBy(
        't1.COMP_CODE', 't1.STO_NO', 't1.STO_DATE', 't1.DEL_DATE', 't1.FromWhsCod',
        't1.COMP_CODE_SUPP', 't1.COMP_CODE_SUPP_DESC', 't1.WhsCode', 't1.COMP_CODE_RCV',
        't1.COMP_CODE_RCV_DESC', 't1.GENCOMM', 't1.SERIES', 't1.is_success',
      );
  }

  private static stoDocuments() {
    const db = this.db;
    return db.from('sto as t1')
      .leftJoin(db.raw('?? AS t2 WITH (NOLOCK)', [this.TB_DN]), function () {
        this.on('t1.docNum', 't2.DO_NO').andOnVal('t2.ORDER_TYPE', '=', 'n-sto');
      })
      .leftJoin(db.raw('?? AS t3 WITH (NOLOCK)', [this.TB_GR]), function () {
        this.on('t1.docNum', 't3.PO_NO').andOnVal('t3.TRK_TYPE', '=', 'n-sto');
      })
      .select([
        't1.status', 't1.docNum',
        db.raw('CONVERT(varchar(10), CAST(t1.stoDate AS date), 105) AS docDate'),
        db.raw('CONVERT(varchar(10), CAST(t1.deliveryDate AS date), 105) AS docDelDate'),
        't1.compCodeFrom', 't1.compCodeSupp', 't1.compDescFrom', 't1.compCodeTo',
        't1.compCodeRcv', 't1.compDescTo', 't1.remarks', 't1.series',
        't1.need_dn_gr', 't1.uploadAt',
        db.raw(`CASE
          WHEN t2.jo_status = 3 THEN 'Posted Sap'
          WHEN t2.ismatch = 1 THEN 'DN Arrived'
          WHEN t2.ismatch = 0 THEN 'Not Match Dn'
          ELSE 'Waiting DN'
        END AS statusDn`),
        db.raw(`CASE
          WHEN t3.jo_status = 3 THEN 'Posted Sap'
          WHEN t3.ismatch = 1 THEN 'GR Arrived'
          WHEN t3.ismatch = 0 THEN 'Not Match GR'
          ELSE 'Waiting GR'
        END AS statusGr`),
        't1.stoDate', 't1.deliveryDate',
      ])
      .groupBy(
        't1.status', 't1.docNum', 't1.stoDate', 't1.deliveryDate', 't1.compCodeFrom',
        't1.compCodeSupp', 't1.compDescFrom', 't1.compCodeTo', 't1.compCodeRcv',
        't1.compDescTo', 't1.remarks', 't1.series', 't1.need_dn_gr', 't1.uploadAt',
        't2.jo_status', 't2.ismatch', 't3.jo_status', 't3.ismatch',
      );
  }

  static async detailItemsSto(input: docUploadPayload, series: string | null): Promise<StoDetailItem[]> {
    const query = this.db.raw(`
      WITH sto AS (
        SELECT DISTINCT
          t1.STO_NO AS docNum, t1.SERIES AS series, t1.LINE_NO AS lineNum,
          t1.SKU AS itemCode, t1.SKU_DESC AS itemName, t1.QTY AS qty,
          CASE WHEN t1.LOT IS NOT NULL THEN
            CONVERT(DATE, CONCAT('20', LEFT(t1.LOT, 2), '-', SUBSTRING(t1.LOT, 3, 2), '-', RIGHT(t1.LOT, 2)), 120)
          END AS lot, t1.BATCHNUM AS batchNum,
          CASE
            WHEN ISNUMERIC(t1.COMP_CODE_SUPP) = 1 AND ISNUMERIC(t1.COMP_CODE_RCV) = 1 THEN 'between'
            WHEN ISNUMERIC(t1.COMP_CODE_SUPP) = 0 AND ISNUMERIC(t1.COMP_CODE_RCV) = 1 THEN 'need gr'
            WHEN ISNUMERIC(t1.COMP_CODE_SUPP) = 1 AND ISNUMERIC(t1.COMP_CODE_RCV) = 0 THEN 'need dn'
            ELSE 'uknown'
          END AS need_dn_gr
        FROM ?? AS t1 WITH (NOLOCK)
        WHERE t1.is_cancel = 0 AND t1.COMPANY_ID = ? AND t1.STO_NO = ?
          AND t1.STO_TYPE = 'NORMAL'
          AND (t1.SERIES = ? OR (t1.SERIES IS NULL AND ? IS NULL))
      ),
      filtered_sto AS (
        SELECT docNum, series, need_dn_gr, lineNum, itemCode, itemName, SUM(qty) AS qty
        FROM sto
        GROUP BY docNum, series, need_dn_gr, lineNum, itemCode, itemName
      ),
      batchDn AS (
        SELECT LineNum AS lineNum, SKU AS itemCode, CASE WHEN LOT IS NOT NULL THEN
            CONVERT(DATE, CONCAT('20', LEFT(LOT, 2), '-', SUBSTRING(LOT, 3, 2), '-', RIGHT(LOT, 2)), 120)
          END AS lot, QTY AS qtyDn,
          CASE WHEN jo_status = 3 THEN '-' ELSE note END AS noteDn
        FROM ?? WITH (NOLOCK)
        WHERE DO_NO = ? AND ORDER_TYPE = 'n-sto'
          AND (SERIES = ? OR (SERIES IS NULL AND ? IS NULL))
      ),
      batchGr AS (
        SELECT LINE_NO AS lineNum, SKU AS itemCode, CASE WHEN VFDAT IS NOT NULL THEN
            CONVERT(DATE, CONCAT('20', LEFT(VFDAT, 2), '-', SUBSTRING(VFDAT, 3, 2), '-', RIGHT(VFDAT, 2)), 120)
          END AS lot, QTYGR AS qtyGr,
          CASE WHEN jo_status = 3 THEN '-' ELSE note_gilang END AS noteGr
        FROM ?? WITH (NOLOCK)
        WHERE PO_NO = ? AND TRK_TYPE = 'n-sto'
          AND (SERIES = ? OR (SERIES IS NULL AND ? IS NULL))
      )
      SELECT s.docNum, s.series, s.need_dn_gr, s.lineNum, s.itemCode, s.itemName, u.uomTo AS uom, s.qty,
        (
          SELECT b.lot, SUM(b.qty) AS qty, SUM(b.qtyDn) AS qtyDn, SUM(b.qtyGr) AS qtyGr,
            STRING_AGG(CAST(b.noteDn AS nvarchar(max)), ' | ') AS noteDn,
            STRING_AGG(CAST(b.noteGr AS nvarchar(max)), ' | ') AS noteGr
          FROM (
            SELECT lot, qty, NULL AS qtyDn, NULL AS qtyGr, NULL AS noteDn, NULL AS noteGr
            FROM sto
            WHERE lineNum = s.lineNum AND itemCode = s.itemCode AND need_dn_gr = s.need_dn_gr

            UNION ALL

            SELECT lot, NULL, qtyDn, NULL, noteDn, NULL
            FROM batchDn
            WHERE lineNum = s.lineNum AND itemCode = s.itemCode AND s.need_dn_gr IN ('between', 'need dn')

            UNION ALL

            SELECT lot, NULL, NULL, qtyGr, NULL, noteGr
            FROM batchGr
            WHERE lineNum = s.lineNum AND itemCode = s.itemCode AND s.need_dn_gr IN ('between', 'need gr')
          ) AS b
          GROUP BY b.lot
          ORDER BY b.lot
          FOR JSON PATH, INCLUDE_NULL_VALUES
        ) AS batches
      FROM filtered_sto AS s
      OUTER APPLY (
        SELECT TOP (1) uomTo
        FROM WMS.dbo.View_Mst_ItemUomConversion
        WHERE itemCode = s.itemCode
        ORDER BY uomTo
      ) AS u
      ORDER BY s.lineNum, s.itemCode
    `, [
      this.TB_STO, input.companyId, input.docNum, series, series,
      this.TB_DN, input.docNum, series, series,
      this.TB_GR, input.docNum, series, series,
    ]);

    type DetailRow = Omit<StoDetailItem, 'batches' | 'errorBatch' | 'qtyDn' | 'qtyGr'> & { batches: string | null };
    const rows = await this.query<DetailRow[]>(query);

    return rows.map(({ batches: batchJson, ...item }) => {
      const batches: StoDetailBatch[] = [];
      const errorBatch: StoDetailBatch[] = [];
      const needsDn = item.need_dn_gr === 'between' || item.need_dn_gr === 'need dn';
      const needsGr = item.need_dn_gr === 'between' || item.need_dn_gr === 'need gr';
      const allBatches: StoDetailBatch[] = batchJson ? JSON.parse(batchJson) : [];
      let qtyDn: number | null = null;
      let qtyGr = 0;

      for (const batch of allBatches) {
        if (batch.qtyDn !== null) qtyDn = (qtyDn ?? 0) + batch.qtyDn;
        qtyGr += batch.qtyGr ?? 0;

        const hasStoQty = batch.qty !== null;
        const dnMismatch = needsDn && hasStoQty !== (batch.qtyDn !== null);
        const grMismatch = needsGr && hasStoQty !== (batch.qtyGr !== null);
        if (hasStoQty) batches.push(batch);
        if (dnMismatch || grMismatch) errorBatch.push(batch);
      }

      return { ...item, qtyDn, qtyGr, batches, errorBatch };
    });
  }

  static async countSummarySto(companyId: companyIdType) : Promise<ISummaryCount> {
    try {
      const db      = this.db;
      const builder = db.raw(`
        SELECT
            COUNT(DISTINCT CASE WHEN CAST(created_at AS date) = CAST(GETDATE() AS date) THEN CONCAT(STO_NO, '|', SERIES) END) AS today,
            COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -7, GETDATE()) AS date) THEN CONCAT(STO_NO, '|', SERIES) END) AS last7Days,
            COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -30, GETDATE()) AS date) THEN CONCAT(STO_NO, '|', SERIES) END) AS last30Days
        FROM ??
        WHERE COMPANY_ID = ?
          AND is_cancel = 1
          AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)   
          AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)); 
      `, [this.TB_STO, companyId]);

      const result = await this.query(builder);
        
      return result as ISummaryCount;
    } catch (error: unknown) { 
      logger.error(`Error in countSummarySto: ${error}`);
      return {
        today: 0, 
        last7Days:0,
        last30Days:0
      } as ISummaryCount;
    } 
  }
}

export default StoModel;
