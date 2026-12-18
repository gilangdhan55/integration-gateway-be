import type { AsnDetailItem } from '../../types/asn.js';
import type { docUploadPayload, ISummaryCount } from '../../types/base.js';
import BaseModel from './baseModel.js';
import { dbName } from '../../helper/app-helper.js';
import type { LoadAsnPayload } from '../../schemas/global.schema.js';
import type { AsnDocument, asnTypesDoc, IAffectedInsertAsnLocal, IAsnColdspace, IAsnlocalKeyDelete, IAsnValidationDoc, ILoadAsnDocuments, ILocalAsn } from '../../types/asn.js';
import logger from '../../config/logger.js';
import { companyDbType, companyIdType, trkTypeDocType } from '../../types/base.js';
import { execDo } from '../../helper/db-helper.js';
import { AppError } from '../../utils/AppError.js';

class AsnModel extends BaseModel {

  static async loadListAsn(
    options: LoadAsnPayload, 
    signal?: AbortSignal
  ): Promise<ILoadAsnDocuments> {
    const db        = this.db;
    const companyDb = dbName[options.companyId];
    const dateFrom    = options.dateFrom
      ? '>= CONVERT(date, ?, 23)'
      : '> DATEADD(day, -30, CAST(GETDATE() AS date))';
    const dateTo = options.dateTo ? 'CONVERT(date, ?, 23)' : 'CAST(GETDATE() AS date)';
    const sql = `
      WITH asn AS (
        SELECT t1.COMP_CODE AS compCode, MAX(t1.is_success) AS is_success,
          MAX(t1.ASN_DOC_NO) AS docNum, MAX(t1.ASN_TYPE) AS trkType,
          CAST(MAX(t1.ASN_DATE) AS date) AS docDate, CAST(MAX(t1.ETA) AS date) AS delDate,
          MAX(t1.GENCOMM) AS comments, MAX(t1.created_at) AS uploadAt, SUM(t1.Qty) AS qty
        FROM ?? AS t1 WITH (NOLOCK)
        WHERE t1.ASN_TYPE NOT IN ('RPLC', 'PROD', 'SMPL')
          AND t1.COMPANY_ID = ?
          AND CONVERT(date, t1.created_at, 23) ${dateFrom}
          AND CONVERT(date, t1.created_at, 23) < DATEADD(day, 1, ${dateTo})
        GROUP BY t1.is_success, t1.COMP_CODE, t1.ASN_DOC_NO, t1.ASN_TYPE, t1.ASN_DATE, t1.ETA, t1.GENCOMM
      ),
      GrAgg AS (
        SELECT gr.PO_NO, gr.TRK_TYPE, gr.COMP_CODE, MAX(gr.WMS_ASN_NO) AS wmsAsnNumber,
          MAX(CASE WHEN gr.jo_status = 3 THEN 1 ELSE 0 END) AS has_posted_sap,
          SUM(gr.QTYGR) AS qtyGr, gr.doc_num AS grNumber
        FROM ?? AS gr WITH (NOLOCK)
        WHERE EXISTS (
          SELECT 1 FROM asn WHERE asn.docNum = gr.PO_NO AND asn.trkType = gr.TRK_TYPE
        )
        GROUP BY gr.PO_NO, gr.TRK_TYPE, gr.COMP_CODE, gr.doc_num
      ),
      AsnStatus AS (
        SELECT docNum, trkType, compCode,
          MAX(CASE WHEN is_success = 2 THEN 1 ELSE 0 END) AS has_failed,
          MIN(CASE WHEN is_success = 1 THEN 1 ELSE 0 END) AS all_success,
          SUM(qty) AS qty
        FROM asn
        GROUP BY docNum, trkType, compCode
      ),
      CompStatus AS (
        SELECT s.docNum, s.trkType, s.compCode, gr.wmsAsnNumber,
          CASE
            WHEN s.has_failed = 1 THEN 'Failed'
            WHEN s.all_success = 1 THEN 'Success'
            ELSE 'Waiting'
          END AS uploadStatus,
          CASE
            WHEN s.qty = gr.qtyGr AND gr.has_posted_sap = 1 THEN 'Posted Sap'
            WHEN s.qty <> gr.qtyGr AND gr.has_posted_sap = 1 THEN 'Posted Partial'
            WHEN s.qty = gr.qtyGr AND gr.has_posted_sap = 0 THEN 'GR Received'
            WHEN s.qty <> gr.qtyGr AND gr.has_posted_sap = 0 THEN 'GR Partial'
            ELSE 'Waiting GR'
          END AS grStatus,
          gr.grNumber
        FROM AsnStatus AS s
        LEFT JOIN GrAgg AS gr
          ON gr.PO_NO = s.docNum AND gr.TRK_TYPE = s.trkType AND gr.COMP_CODE = s.compCode
      ),
      CompJsonRow AS (
        SELECT c.docNum, c.trkType, c.compCode, c.grNumber,
          (
            SELECT c.compCode, c.wmsAsnNumber, c.uploadStatus, c.grStatus, c.grNumber
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
          ) AS objJson
        FROM CompStatus AS c
      ),
      CompJson AS (
        SELECT docNum, trkType,
          JSON_QUERY('[' + STRING_AGG(objJson, ',')
            WITHIN GROUP (ORDER BY compCode, grNumber) + ']') AS compStatus
        FROM CompJsonRow
        GROUP BY docNum, trkType
      ),
      documents AS (
        SELECT DISTINCT t1.docNum, t1.trkType, t1.docDate, t1.delDate, ISNULL(t2.cardCode, 'VIRTUAL') as vendor, 
          ISNULL(t2.cardName, 'VIRTUAL') as vendorName, t2.NumAtCard AS noReff, t1.comments,
          t3.SeriesName AS seriesName, cj.compStatus, t1.uploadAt
        FROM asn AS t1
        INNER JOIN ?? AS t2 WITH (NOLOCK) ON t1.docNum = t2.DocNum
        INNER JOIN ?? AS t3 WITH (NOLOCK) ON t2.Series = t3.Series
        LEFT JOIN CompJson AS cj ON cj.docNum = t1.docNum AND cj.trkType = t1.trkType
      )
    `;
    const bindings = [this.TB_ASN, options.companyId];
    if (options.dateFrom) bindings.push(options.dateFrom);
    if (options.dateTo) bindings.push(options.dateTo);
    bindings.push(this.TB_GR, `PKSRV-SAP.${companyDb}.dbo.ORRR`, `PKSRV-SAP.${companyDb}.dbo.NNM1`);

    let filter = '';
    if (options.search) {
      filter = `
        WHERE CONVERT(nvarchar(50), docNum) LIKE ? ESCAPE '~'
          OR CONVERT(char(10), docDate, 23) LIKE ? ESCAPE '~'
          OR seriesName LIKE ? ESCAPE '~'
          OR vendorName LIKE ? ESCAPE '~'
      `;
      const pattern = this.documentSearchPattern(options.search);
      bindings.push(pattern, pattern, pattern, pattern);
    }

    const { page = 1, limit = 10, sortBy, sortOrder } = options;
    const sortColumns = { docDelDate: 'delDate', series: 'seriesName' };
    const sortColumn = sortColumns[sortBy as keyof typeof sortColumns] ?? sortBy;
    const direction = sortOrder === 'asc' ? 'ASC' : 'DESC';
    const orderColumns = [sortColumn, ...['docNum', 'trkType'].filter(column => column !== sortColumn)];
    const list = db.raw(`
      ${sql}
      SELECT * FROM documents ${filter}
      ORDER BY ?? ${direction}${orderColumns.slice(1).map(() => ', ??').join('')}
      OFFSET ? ROWS FETCH NEXT ? ROWS ONLY
    `, [...bindings, ...orderColumns, (page - 1) * limit, limit]);
    const count = db.raw(`${sql} SELECT COUNT_BIG(*) AS totalRecord FROM documents ${filter}`, bindings);

    type AsnRow = Omit<AsnDocument, 'compStatus'> & { compStatus: string | null };
    const [rows, counts] = await Promise.all([
      this.queryDocumentList<AsnRow>(list, signal),
      this.queryDocumentList<{ totalRecord: number | string }>(count, signal),
    ]);
    const data: AsnDocument[] = rows.map(({ compStatus, ...row }) => ({
      ...row,
      compStatus: compStatus ? JSON.parse(compStatus) : [],
    }));
    const totalRecord = Number(counts[0].totalRecord);

    return { data, page, limit, totalRecord, totalPage: Math.ceil(totalRecord / limit) };
  }

  static async headerDocumentNty(input: docUploadPayload): Promise<AsnDocument | undefined> {
    const companyDb = dbName[input.companyId];
    const query = this.db.raw(`
      WITH asn AS (
        SELECT t1.COMP_CODE compCode,
          MAX(t1.is_success) is_success,
          MAX(t1.ASN_DOC_NO) docNum,
          MAX(t1.ASN_TYPE) trkType,
          CAST(MAX(t1.ASN_DATE) AS date) docDate,
          CAST(MAX(t1.ETA) AS date) delDate,
          MAX(t1.GENCOMM) comments,
          MAX(t1.created_at) uploadAt,
          SUM(t1.Qty) qty
        FROM ?? t1 (NOLOCK)
        WHERE t1.ASN_TYPE = 'N-TY'
          AND t1.COMPANY_ID = ?
          AND t1.ASN_DOC_NO = ?
          AND CONVERT(date, t1.ASN_DATE, 23) > DATEADD(day, -30, CAST(GETDATE() AS date))
          AND CONVERT(date, t1.ASN_DATE, 23) < DATEADD(day, 1, CAST(GETDATE() AS date))
        GROUP BY t1.is_success, t1.COMP_CODE, t1.ASN_DOC_NO, t1.ASN_TYPE, t1.ASN_DATE, t1.ETA, t1.GENCOMM
      ),
      GrAgg AS (
        SELECT gr.PO_NO, gr.TRK_TYPE, gr.COMP_CODE,
          MAX(gr.WMS_ASN_NO) AS wms_asn,
          MAX(gr.jo_status) jo_status,
          MAX(CASE WHEN gr.jo_status = 3 THEN 1 ELSE 0 END) AS has_posted_sap,
          SUM(QTYGR) qtyGr,
          gr.doc_num AS grNumber
        FROM ?? gr (NOLOCK)
        WHERE EXISTS (SELECT 1 FROM asn WHERE asn.docNum = gr.PO_NO AND asn.trkType = gr.TRK_TYPE)
        GROUP BY gr.PO_NO, gr.TRK_TYPE, gr.COMP_CODE, gr.doc_num
      ),
      AsnStatus AS (
        SELECT s.docNum ASN_DOC_NO, s.trkType ASN_TYPE, s.compCode COMP_CODE,
          MAX(CASE WHEN s.is_success = 2 THEN 1 ELSE 0 END) AS has_failed,
          MIN(CASE WHEN s.is_success = 1 THEN 1 ELSE 0 END) AS all_success,
          SUM(s.qty) qty
        FROM asn s (NOLOCK)
        GROUP BY s.docNum, s.trkType, s.compCode
      ),
      CompStatus AS (
        SELECT d.ASN_DOC_NO, d.ASN_TYPE, d.COMP_CODE,
          a.wms_asn AS wmsAsnNumber,
          CASE
            WHEN d.has_failed = 1 THEN 'Failed'
            WHEN d.all_success = 1 THEN 'Success'
            ELSE 'Waiting'
          END AS uploadStatus,
          CASE
            WHEN d.qty = a.qtyGr AND a.has_posted_sap = 1 THEN 'Posted Sap'
            WHEN d.qty != a.qtyGr AND a.has_posted_sap = 1 THEN 'Posted Partial'
            WHEN d.qty = a.qtyGr AND a.has_posted_sap != 1 THEN 'GR Received'
            WHEN d.qty != a.qtyGr AND a.has_posted_sap != 1 THEN 'GR Partial'
            ELSE 'Waiting GR'
          END AS grStatus,
          a.grNumber
        FROM AsnStatus d
        LEFT JOIN GrAgg a ON a.PO_NO = d.ASN_DOC_NO
          AND a.TRK_TYPE = d.ASN_TYPE
          AND a.COMP_CODE = d.COMP_CODE
      ),
      HeaderKey AS (
        SELECT DISTINCT ASN_DOC_NO, ASN_TYPE FROM CompStatus
      ),
      CompJsonRow AS (
        SELECT c.ASN_DOC_NO, c.ASN_TYPE, c.COMP_CODE,
          (
            SELECT c.COMP_CODE AS compCode, c.wmsAsnNumber, c.uploadStatus, c.grStatus, c.grNumber
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
          ) AS objJson
        FROM CompStatus c
      ),
      CompJson AS (
        SELECT r.ASN_DOC_NO, r.ASN_TYPE,
          JSON_QUERY('[' + STRING_AGG(r.objJson, ',')
            WITHIN GROUP (ORDER BY r.COMP_CODE) + ']') AS compStatus
        FROM CompJsonRow r
        GROUP BY r.ASN_DOC_NO, r.ASN_TYPE
      )
      SELECT DISTINCT t1.docNum, t1.trkType, t1.docDate, t1.delDate,
        ISNULL(t2.cardCode, 'VIRTUAL') vendor,
        ISNULL(t2.cardName, 'VIRTUAL') vendorName,
        t2.numAtCard noReff, t1.comments, t3.seriesName, cj.compStatus, t1.uploadAt
      FROM asn t1
      INNER JOIN ?? AS t2 (NOLOCK) ON t1.docNum = t2.DocNum
      INNER JOIN ?? AS t3 (NOLOCK) ON t2.series = t3.series
      LEFT JOIN CompJson cj ON cj.ASN_DOC_NO = t1.docNum AND cj.ASN_TYPE = t1.trkType
      GROUP BY t1.qty, t1.docNum, t1.trkType, t1.docDate, t1.delDate, t2.cardCode,
        t2.cardName, t2.numAtCard, t1.comments, cj.compStatus, t3.seriesName, t1.uploadAt
    `, [
      this.TB_ASN, input.companyId, input.docNum, this.TB_GR,
      `PKSRV-SAP.${companyDb}.dbo.ORRR`, `PKSRV-SAP.${companyDb}.dbo.NNM1`,
    ]);

    type HeaderRow = Omit<AsnDocument, 'compStatus'> & { compStatus: string | null };
    const [header] = await this.queryDocumentList<HeaderRow>(query);
    if (!header) return undefined;
    return { ...header, compStatus: header.compStatus ? JSON.parse(header.compStatus) : [] };
  }

  static async detailItemsNty(input: docUploadPayload): Promise<AsnDetailItem[]> {
    const query = this.db.raw(`
      WITH batch AS (
        SELECT t1.PO_NO docNum, t1.TRK_TYPE trkType, t1.COMP_CODE compCode,
          t1.LINE_NO lineNum, t1.SKU itemCode,
          SUM(t1.QTYPO) qty, SUM(t1.QTYGR) qtyGr,
          CONVERT(DATE, CONCAT('20', LEFT(t1.VFDAT, 2), '-', SUBSTRING(t1.VFDAT, 3, 2), '-', RIGHT(t1.VFDAT, 2)), 120) AS expDate
        FROM ?? t1
        WHERE t1.COMPANY_ID = ? AND t1.TRK_TYPE = 'N-TY' AND t1.PO_NO = ?
        GROUP BY t1.PO_NO, t1.TRK_TYPE, t1.COMP_CODE, t1.LINE_NO, t1.SKU, t1.VFDAT
      ),
      asn AS (
        SELECT t1.ASN_DOC_NO docNum, t1.COMP_CODE compCode,
          t1.LINE_NO lineNum, t1.[DESC] itemName, t1.ASN_TYPE trkType,
          SUM(t1.QTY) qty, SUM(t2.QTYGR) qtyGr,
          CASE
            WHEN t1.UOM = 'pc' THEN 'PCS'
            WHEN t1.UOM = 'gr' THEN 'Gram'
            WHEN t1.UOM = 'cr' THEN 'Carton'
            ELSE t1.UOM
          END uom
        FROM ?? t1
        LEFT JOIN ?? t2 ON t1.ASN_DOC_NO = t2.PO_NO AND t1.ASN_TYPE = t2.TRK_TYPE AND t1.LINE_NO = t2.LINE_NO
        WHERE t1.COMPANY_ID = ? AND t1.ASN_TYPE = 'N-TY' AND t1.ASN_DOC_NO = ?
        GROUP BY t1.ASN_DOC_NO, t1.COMP_CODE, t1.LINE_NO, t1.[DESC], t1.UOM, t1.ASN_TYPE
      )
      SELECT t1.docNum, t1.compCode, t1.lineNum, t1.itemName, t1.qty, t1.qtyGr, t1.uom,
        (
          SELECT lineNum, itemCode, t1.itemName, qty, qtyGr, expDate FROM batch
          WHERE docNum = t1.docNum AND trkType = t1.trkType AND lineNum = t1.lineNum
          FOR JSON PATH
        ) batch
      FROM asn t1
    `, [
      this.TB_GR, input.companyId, input.docNum,
      this.TB_ASN, this.TB_GR, input.companyId, input.docNum,
    ]);

    type ItemRow = Omit<AsnDetailItem, 'batch'> & { batch: string | null };
    const rows = await this.queryDocumentList<ItemRow>(query);
    return rows.map(({ batch, ...item }) => ({
      ...item,
      batch: batch ? JSON.parse(batch) : [],
    }));
  }

  static async checkExistRrSap( 
    company: companyDbType, 
    operator:  '='|'in'|'like'|'between', 
    docNum : string,  
    docNumTo: string | null
  ) : Promise<IAsnValidationDoc[] | undefined> {
    try {
      const db      = this.db;

      const builder  =  db(db.raw(`[PKSRV-SAP].[${company}].DBO.ORRR as T1 (nolock)`))
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.NNM1 as T2 (nolock)`), 'T1.Series', 'T2.Series')
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.RRR1 as T3 (nolock)`),'T1.DocEntry', 'T3.DocEntry')
      .distinct()
      .select([
        'T1.Docnum AS ASN_DOC_NO',
        db.raw(`'N-TY' as ASN_TYPE`),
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
      
      return result as IAsnValidationDoc[];
    } catch (error: unknown) {
      logger.error(`Error in checkExistRrSap : ${String(error)}`);
      throw error;
    }
  }
  
  static async checkExistRplcSap( 
    company: companyDbType, 
    operator:  '='|'in'|'like'|'between', 
    docNum : string,  
    docNumTo: string | null
  ) : Promise<IAsnValidationDoc[] | undefined> {
    try {
      const db      = this.db;

      const builder  =  db(db.raw(`[PKSRV-SAP].[${company}].DBO.OWTQ as T1 (nolock)`))
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.NNM1 as T2 (nolock)`), 'T1.Series', 'T2.Series')
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.WTQ1 as T3 (nolock)`),'T1.DocEntry', 'T3.DocEntry')
      .distinct()
      .select([
        'T1.Docnum AS ASN_DOC_NO',
        db.raw(`'N-TY' as ASN_TYPE`),
        'T3.LineNum as LINE_NO',
        db.raw('UPPER(T3.ItemCode) as SKU'),
        'T2.Seriesname AS SERIES'
      ])
      .whereLike('T2.Seriesname', 'TG%')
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
      
      return result as IAsnValidationDoc[];
    } catch (error: unknown) {
      logger.error(`Error in checkExistRrSap : ${String(error)}`);
      throw error;
    }
  }

  
  static async checkExistProd( 
    company: companyDbType, 
    operator:  '='|'in'|'like'|'between', 
    docNum : string,  
    docNumTo: string | null,
    type: 's' | 'd' | undefined
  ) : Promise<IAsnValidationDoc[] | undefined> {
    try {
      const db      = this.db;

      const builder  =  db(db.raw(`[PKSRV-SAP].[${company}].DBO.OWOR as T1 (nolock)`))
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.NNM1 as T2 (nolock)`), 'T1.Series', 'T2.Series')
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.WOR1 as T3 (nolock)`),'T1.DocEntry', 'T3.DocEntry')
      .select([
        'T1.Docnum AS ASN_DOC_NO',
        db.raw(`'PROD' as ASN_TYPE`),
        db.raw(`CASE 
          WHEN T1.[Type] = 'S' THEN  T3.Linenum 
          WHEN T1.[Type] = 'D' THEN  T3.Linenum 
        END AS LINE_NO`),
        db.raw(`CASE 
          WHEN T1.[Type] = 'S' THEN  UPPER(T1.ItemCode)
          WHEN T1.[Type] = 'D' THEN  UPPER(T3.ItemCode) 
        END AS SKU`), 
        'T2.Seriesname AS SERIES'
      ]) 
      .modify((qb) => { 
        if(type) {
          qb.where('T1.[Type]', type)
        }
        if(operator === 'in') {
          qb.whereIn('T1.DocNum', docNum.split(','));
        }else if(operator === 'between') {
          qb.whereBetween('T1.DocNum',[docNum, docNumTo]);
        } else {
          qb.where('T1.DocNum', docNum);
        }
      }) 

      const result  = await this.query(builder); 
      
      if(result.length === 0) return [];

      const newResult : IAsnValidationDoc[] = [];

      for(const row of result as IAsnValidationDoc[]){
        if(type === 'd') {
          newResult.push(row);
          continue;
        }
        const exists = newResult.find(item => item.ASN_DOC_NO === row.ASN_DOC_NO);
        if(!exists) newResult.push(row);
      }

      return newResult as IAsnValidationDoc[];
    } catch (error: unknown) {
      logger.error(`Error in checkExistProd : ${String(error)}`);
      throw error;
    }
  }
  
  static async getLocalAsnData(
    docNums: Array<string | number>, 
    trkType: asnTypesDoc[],
    series: Array<string>,
    company: companyIdType
  ) : Promise<ILocalAsn[]> {  
    const db = this.db;  

    const query = db(`${this.TB_ASN} as A`) 
    .distinct()
    .select([
      "A.ASN_DOC_NO",
      "A.ASN_TYPE",
      "A.LINE_NO",
      "A.SKU",
      "A.COMPANY_ID",
      "A.QTY",
      "A.name_file",
      "A.SERIES",
      "A.is_success", 
      "B.jo_status",
      "B.ismatch",
    ]) 
    .leftJoin(this.db.raw(`${this.TB_GR} as b (NOLOCK)`), function () {
      this.on("A.ASN_DOC_NO", "=", "b.PO_NO")
      .andOnVal("b.TRK_TYPE", "=", "A.ASN_TYPE") 
      .andOn("A.SERIES", "=", "B.SERIES") 
    })  
    .whereIn("A.ASN_DOC_NO", docNums) 
    .andWhere("A.COMPANY_ID", company)
    .whereIn("A.ASN_TYPE", trkType)
    .whereIn("A.SERIES", series)
    .orderBy("A.ASN_DOC_NO", "asc");

    const result = await this.query(query);

    return result as ILocalAsn[];
  }

  static async getAsnDataSap(
    trkType: trkTypeDocType,
    company: companyDbType, 
    operator:  '='|'in'|'like'|'between', 
    docNum : string,  
    docNumTo: string | null
  ) : Promise<IAsnColdspace[] | undefined>{
    try {
      const db      = this.db;
      const execSp  = execDo(trkType, 'asn');
      
      if(!execSp) throw new AppError( `Unsupported transaction type: '${trkType}'. Only 'N-TY' is allowed for ASN data retrieval.`, 400);

      const builder = db.raw(`EXEC ${trkType.toLowerCase().includes('prod') ? execSp : execSp} @db= ? , @operator = ? , @docNum = ? , @docNumTo = ? `, [company, operator, docNum, docNumTo]);

      const result = await this.query(builder);

      return result;
    } catch (error: unknown) {
      logger.error(`Error in getAsnDataSap : ${String(error)}`);
      throw error;
    }
  }

  static async deleteAsnLocal(
    input: IAsnlocalKeyDelete[], 
    company: companyIdType
  ) {
    try {
      if (!input?.length) return 0;
      return await this.db(this.TB_ASN)
        .where('COMPANY_ID', company)
        .andWhere(function () {
          for (const r of input) {
            this.orWhere(function () {
              this.where('ASN_DOC_NO', r.ASN_DOC_NO)
                .andWhere('ASN_TYPE', r.ASN_TYPE)
                .andWhere('COMP_CODE', r.COMP_CODE);
            });
          }
        })
        .del();
    } catch (error: unknown) {
      console.error("Error running update cancel ASN:", error);
      return null;
    }
  }

  static async insertAsnLocal(
    data: IAsnColdspace[]
  ): Promise<IAffectedInsertAsnLocal[]|null> {
    try {
      const query = this.db(this.TB_ASN).insert(data).returning(['id', 'COMPANY_ID' ,'ASN_DOC_NO', 'ASN_TYPE', 'ASN_DATE', 'SITE', 'SKU']);

      return query;
    } catch (error: unknown) {
      console.error("Error running insert ASN Log:", error);
      return null;
    } 
  }

  static async countSummaryAsn(companyId: companyIdType) : Promise<ISummaryCount> {
    try {
      const db      = this.db;
      const builder = db.raw(`
        SELECT
            COUNT(DISTINCT CASE WHEN CAST(created_at AS date) = CAST(GETDATE() AS date) THEN CONCAT(ASN_DOC_NO, '|', ASN_TYPE, '|', SERIES) END) AS today,
            COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -7, GETDATE()) AS date) THEN CONCAT(ASN_DOC_NO, '|', ASN_TYPE, '|', SERIES) END) AS last7Days,
            COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -30, GETDATE()) AS date) THEN CONCAT(ASN_DOC_NO, '|', ASN_TYPE, '|', SERIES) END) AS last30Days
        FROM ??
        WHERE COMPANY_ID = ? 
          AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)   
          AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1));  
      `, [this.TB_ASN, companyId]);

      const result = await this.query(builder);
        
      return result as ISummaryCount;
    } catch (error: unknown) { 
      logger.error(`Error in countSummaryAsn: ${error}`);
      return {
        today: 0, 
        last7Days:0,
        last30Days:0
      } as ISummaryCount;
    } 
  }
}

export default AsnModel;
