import BaseModel from './baseModel.js';
import logger from '../../config/logger.js';
import type { LoadDoPayload } from '../../schemas/global.schema.js';
import type { DoDetailItem, DoDocument, DoDocumentRow, IAffectedInsertDoLocal, IDoColdspace, IDOlocalKeyDelete, IDoValidationDoc, ILoadDoDocuments, ILocalDo, DoType, IProgresCheckDo, IUpdateDoPayload, ILocalLastUploadDo } from '../../types/do.js';
import { typedbName, typeCompany, docUploadPayload, trkTypeDocType, typeCompCode } from '../../types/base.js';
import { AppError } from '../../utils/AppError.js';
import { execDo } from '../../helper/db-helper.js';
import { getToday } from '../../helper/date-helper.js';
import { Knex } from 'knex';

 
class DoModel extends BaseModel { 

  static async loadListDo(
    options: LoadDoPayload, 
    signal?: AbortSignal
  ): Promise<ILoadDoDocuments> {
    try {
      const db            = this.db;
      const today         = getToday('yyyy-mm-dd');
      const oneDaysAgo  = getToday('yyyy-mm-dd', today, {days: -1});
      const dateFrom      = options.dateFrom ?? oneDaysAgo;
      const dateTo        = options.dateTo ?? today;
      
      const headers       = db(db.raw(`${this.TB_DO} WITH (NOLOCK)`))
        .select('DO_NO', 'ORDER_TYPE', 'SERIES as series')
        .max({
          STO_NO: 'STO_NO',
          DO_DATE: 'DO_DATE',
          DEL_DATE: 'DEL_DATE',
          SITE: 'SITE',
          SUP_SITE: 'SUP_SITE',
          CONSIGNEE_DESC: 'CONSIGNEE_DESC',
          OUTLETID: 'OUTLETID',
          created_at: 'created_at',

        })
        .where({ COMPANY_ID: options.companyId, is_cancel: 0 })
        .whereNotIn('ORDER_TYPE', ['PROD', 'RPLC'])
        .where(db.raw('CAST(created_at AS DATE) >= CAST(? AS DATE)', [dateFrom]))
        .where(db.raw('CAST(created_at AS DATE) < DATEADD(day, 1, CAST(? AS DATE))', [dateTo]))
        .groupBy('DO_NO', 'ORDER_TYPE', 'SERIES');

      const source = db.from('DoHeader as t1');

      if (options.search) {
        const pattern = this.documentSearchPattern(options.search);
        source.where(function () {
          this.whereRaw("CONVERT(nvarchar(50), t1.DO_NO) LIKE ? ESCAPE '~'", [pattern])
            .orWhereRaw("CONVERT(nvarchar(50), t1.STO_NO) LIKE ? ESCAPE '~'", [pattern])
            .orWhereRaw("CONVERT(char(10), t1.DO_DATE, 23) LIKE ? ESCAPE '~'", [pattern])
            .orWhereRaw("t1.OUTLETID LIKE ? ESCAPE '~'", [pattern]);
        });
      }

      const documents = source.clone()
        .joinRaw(`OUTER APPLY (
          SELECT TOP (1) mc.Ship_Point_Description
          FROM ms_customer_cs mc WITH (NOLOCK)
          WHERE mc.Ship_Point_ID = t1.SITE
          ORDER BY mc.id
        ) t2`)
        .joinRaw(`
          LEFT JOIN CompJson cj ON cj.DO_NO = t1.DO_NO AND cj.ORDER_TYPE = t1.ORDER_TYPE AND cj.SERIES = t1.series
          LEFT JOIN SjNo sj ON sj.DO_NO = t1.DO_NO AND sj.ORDER_TYPE = t1.ORDER_TYPE AND sj.SERIES = t1.series`)
        .select(db.raw(`
          t1.ORDER_TYPE AS trkType,
          t1.DO_NO AS docNum,
          t1.series AS series,
          t1.STO_NO AS noReff,
          CAST(t1.DO_DATE AS DATE) AS docDate,
          CAST(t1.DEL_DATE AS DATE) AS delDate,
          t1.SITE AS vendor,
          CASE
            WHEN t1.ORDER_TYPE IN ('smpl', 'rplc', 'prod') THEN CONCAT('VIRTUAL', '-', t1.SUP_SITE)
            ELSE t2.Ship_Point_Description
          END AS vendorName,
          CASE
            WHEN t1.ORDER_TYPE IN ('smpl', 'rplc', 'prod') THEN CONCAT(t1.SUP_SITE, '-', t1.CONSIGNEE_DESC)
            ELSE t1.OUTLETID
          END AS shippment,
          cj.compStatus,
          t1.created_at,
          sj.doc_num AS sjNo
        `));

      const unpaged = options.page === undefined && options.limit === undefined;

      const { page  = 1, limit = 10 } = options;
      const offset  = (page - 1) * limit;
      
      const list = db.with('DoHeader', headers)
        .with('DnAgg', db.raw(`
          SELECT dn.DO_NO, dn.ORDER_TYPE, dn.SERIES, dn.COMP_CODE,
            MAX(dn.pl_np) AS pl_np,
            MAX(CASE WHEN dn.jo_status = 3 THEN 1 ELSE 0 END) AS has_posted_sap,
            MAX(CASE WHEN dn.ismatch = 0 THEN 1 ELSE 0 END) AS has_not_match,
            MAX(CASE WHEN dn.ismatch = 1 THEN 1 ELSE 0 END) AS has_match
          FROM ?? dn WITH (NOLOCK)
          GROUP BY dn.DO_NO, dn.ORDER_TYPE, dn.SERIES, dn.COMP_CODE
        `, [this.TB_DN]))
        .with('DoStatus', db.raw(`
          SELECT s.DO_NO, s.ORDER_TYPE, s.SERIES, s.COMP_CODE,
            MAX(CAST(s.is_new_sku AS INT)) AS max_new_sku,
            MAX(CAST(s.is_new_outlet AS INT)) AS max_new_outlet,
            MAX(CASE WHEN s.is_success = 3 THEN 1 ELSE 0 END) AS has_failed,
            MAX(CASE WHEN s.is_success = 2 THEN 1 ELSE 0 END) AS has_history_error,
            MIN(CASE WHEN s.is_success = 1 THEN 1 ELSE 0 END) AS all_success
          FROM ?? s WITH (NOLOCK)
          WHERE s.is_cancel = 0 AND s.COMPANY_ID = ?
          GROUP BY s.DO_NO, s.ORDER_TYPE, s.SERIES, s.COMP_CODE
        `, [this.TB_DO, options.companyId]))
        .with('CompStatus', db.raw(`
          SELECT d.DO_NO, d.ORDER_TYPE, d.SERIES, d.COMP_CODE, a.pl_np AS plNumber,
            CASE
              WHEN d.max_new_sku = 1 THEN 'Waiting Upload Sku'
              WHEN d.max_new_outlet = 1 THEN 'Waiting Upload Outlet'
              WHEN d.has_failed = 1 THEN 'Failed'
              WHEN d.has_history_error = 1 THEN 'History Error'
              WHEN d.all_success = 1 THEN 'Success'
              ELSE 'Waiting'
            END AS uploadStatus,
            CASE
              WHEN a.has_posted_sap = 1 THEN 'Posted Sap'
              WHEN a.has_not_match = 1 THEN 'Partial / DN Not match'
              WHEN a.has_match = 1 THEN 'DN Arrived'
              ELSE 'Waiting DN'
            END AS dnStatus
          FROM DoStatus d
          LEFT JOIN DnAgg a ON a.DO_NO = d.DO_NO
            AND a.ORDER_TYPE = d.ORDER_TYPE AND a.SERIES = d.SERIES AND a.COMP_CODE = d.COMP_CODE
        `))
        .with('HeaderKey', db.raw('SELECT DISTINCT DO_NO, ORDER_TYPE, SERIES FROM CompStatus'))
        .with('CompJson', db.raw(`
          SELECT k.DO_NO, k.ORDER_TYPE, k.SERIES, j.compStatus
          FROM HeaderKey k
          OUTER APPLY (
            SELECT JSON_QUERY((
              SELECT c.COMP_CODE AS compCode, c.plNumber, c.uploadStatus, c.dnStatus
              FROM CompStatus c
              WHERE c.DO_NO = k.DO_NO AND c.ORDER_TYPE = k.ORDER_TYPE AND c.SERIES = k.SERIES
              ORDER BY c.COMP_CODE
              FOR JSON PATH
            )) AS compStatus
          ) j
        `))
        .with('SjNo', db.raw(`
          SELECT dn.DO_NO, dn.ORDER_TYPE, dn.SERIES, MIN(dn.doc_num) AS doc_num
          FROM ?? dn WITH (NOLOCK)
          GROUP BY dn.DO_NO, dn.ORDER_TYPE, dn.SERIES
        `, [this.TB_DN]))
        .from(documents.as('documents'));

      const sortColumns = {
        uploadAt: 'created_at',
        docDelDate: 'delDate',
        companyId: db.raw('(SELECT ?)', [options.companyId]),
        status: db.raw("JSON_VALUE(compStatus, '$[0].uploadStatus')"),
        compCode: db.raw("JSON_VALUE(compStatus, '$[0].compCode')"),
      };

      const sortColumn = sortColumns[options.sortBy as keyof typeof sortColumns] ?? options.sortBy;
      
      list.orderBy(sortColumn, options.sortOrder);

      const count = source.clone().with('DoHeader', headers)
      .select(db.raw('COUNT_BIG(*) AS totalRecord'));

      const [rows, counts] = await Promise.all([
        this.queryDocumentList<DoDocumentRow>(list.offset(offset).limit(limit), signal),
        unpaged ? [] : this.queryDocumentList<{ totalRecord: number | string }>(count, signal),
      ]);

      const data = rows.map(({ compStatus, ...document }) => ({
        ...document,
        compStatus: compStatus === null ? [] : JSON.parse(compStatus),
      }));

      const totalRecord = unpaged ? data.length : Number(counts[0].totalRecord);

      return {
        data,
        page,
        limit: unpaged ? data.length : limit,
        totalRecord,
        totalPage: Math.ceil(totalRecord / limit),
      };
    } catch (error: unknown) {
      if (!signal?.aborted) logger.error(`Error in load List Do: ${String(error)}`);
      throw error;
    }
  }

  static async checkExistDoItemSap( 
    company: typedbName, 
    operator:  '='|'in'|'like'|'between', 
    docNum : string,  
    docNumTo: string | null,
    compCode: string | null
  ) : Promise<IDoValidationDoc[] | undefined> {
    try {
      const db      = this.db;

      const builder  =  db(db.raw(`[PKSRV-SAP].[${company}].DBO.ORDR as T1 WITH (nolock)`))
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.NNM1 as T2 WITH (nolock)`), 'T1.Series', 'T2.Series')
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.RDR1 as T3 WITH (nolock)`),'T1.DocEntry', 'T3.DocEntry')
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.OWHS as T4 WITH (nolock)`), function() {
        this.on('T3.WhsCode', 'T4.WhsCode')
        .andOnNotNull('T4.[Location]')
      })
      .distinct()
      .select([
        db.raw(`
          CASE
            WHEN T1.CardCode IS NULL THEN T4.WhsName
            ELSE T1.CardCode
          END AS [SITE]
        `),
        'T1.Docnum AS DO_NO',
        db.raw(`
          CASE 
            WHEN T1.DocType = 'I' AND T1.U_BUNDLING_CS = 'Y' AND T1.docnum not in ('260068478','260068884') THEN 'BUND' 
            ELSE 'ITEM'
          END AS ORDER_TYPE
        `),
        'T3.LineNum as LINE_NO', 
        db.raw('UPPER(T3.ItemCode) as SKU'),
        'T2.Seriesname AS SERIES',
        db.raw(`CASE
          WHEN T1.Shiptocode IS NULL THEN T4.WhsName
          ELSE T1.Shiptocode
        END AS OUTLETID`)
      ])
      .modify((qb) => { 
        if(operator === 'in') {
          qb.whereIn('T1.DocNum', docNum.split(','));
        }else if(operator === 'between') {
          qb.whereBetween('T1.DocNum',[docNum, docNumTo]);
        } else {
          qb.where('T1.DocNum', docNum);
        }
        if(compCode){
          qb.whereRaw(`
            CASE
              WHEN T4.[Location] = 1 THEN '1109'
              WHEN T4.[Location] = 2 THEN '1110'
              WHEN T4.[Location] = 3 THEN '1107'
              WHEN T4.[Location] = 4 THEN '1108'
            END = ?
          `, [compCode])
        }
      })
      .orderBy('T1.docNum', 'asc')

      const result  = await this.query(builder); 
      
      return result as IDoValidationDoc[];
    } catch (error: unknown) {
      logger.error(`Error in getPoDataSap : ${String(error)}`);
      throw error;
    }
  }

  static async checkExistDoItSap( 
    company: typedbName, 
    operator:  '='|'in'|'like'|'between', 
    docNum : string,  
    docNumTo: string | null,
    compCode: string | null | undefined, 
  ) : Promise<IDoValidationDoc[] | undefined> {
    try {
      const db      = this.db;

      const builder  =  db(db.raw(`[PKSRV-SAP].[${company}].DBO.OWTQ as T1 WITH (nolock)`))
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.NNM1 as T2 WITH (nolock)`), 'T1.Series', 'T2.Series')
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.WTQ1 as T3 WITH (nolock)`),'T1.DocEntry', 'T3.DocEntry')
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.OWHS as T4 WITH (nolock)`), function() {
        this.on('T3.WhsCode', 'T4.WhsCode')
        .andOnNotNull('T4.[Location]')
      })
      .distinct()
      .select([ 
        db.raw(`
          CASE
            WHEN T1.CardCode IS NULL THEN T4.WhsName
            ELSE T1.CardCode
          END AS [SITE]
        `),
        'T1.Docnum AS DO_NO',
        db.raw(`
          CASE 
            WHEN T2.SeriesName LIKE 'RF%' THEN 'SMPL'
            WHEN T2.SeriesName LIKE 'LS%' THEN 'LSTG'
            WHEN T2.SeriesName LIKE 'TG%' THEN 'RPLC'
          END AS ORDER_TYPE
        `),
        'T3.LineNum as LINE_NO', 
        db.raw('UPPER(T3.ItemCode) as SKU'),
        'T2.Seriesname AS SERIES', 
        db.raw(`CASE
          WHEN T1.Shiptocode IS NULL THEN T4.WhsName
          ELSE T1.Shiptocode
        END AS OUTLETID`)
      ])
      .whereRaw(`
        (T2.SeriesName LIKE 'RF%' OR T2.SeriesName LIKE 'LS%' OR T2.SeriesName LIKE 'TG%')
      `)
      .modify((qb) => { 
        if(operator === 'in') {
          qb.whereIn('T1.DocNum', docNum.split(','));
        }else if(operator === 'between') {
          qb.whereBetween('T1.DocNum',[docNum, docNumTo]);
        } else {
          qb.where('T1.DocNum', docNum);
        } 
        if(compCode){
          qb.whereRaw(`
            CASE
              WHEN T4.[Location] = 1 THEN '1109'
              WHEN T4.[Location] = 2 THEN '1110'
              WHEN T4.[Location] = 3 THEN '1107'
              WHEN T4.[Location] = 4 THEN '1108'
            END = ?
          `, [compCode])
        }
      })
      .orderBy('T1.docNum', 'asc')

      const result  = await this.query(builder); 
      
      return result as IDoValidationDoc[];
    } catch (error: unknown) {
      logger.error(`Error in getPoDataSap : ${String(error)}`);
      throw error;
    }
  }

  static async checkExistProd( 
    company: typedbName, 
    operator:  '='|'in'|'like'|'between', 
    docNum : string,  
    docNumTo: string | null, 
    type: string | undefined 
  ) : Promise<IDoValidationDoc[] | undefined> { 
    try {
      const db      = this.db;

      const builder  =  db(db.raw(`[PKSRV-SAP].[${company}].DBO.OWOR as T1 WITH (nolock)`))
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.NNM1 as T2 WITH (nolock)`), 'T1.Series', 'T2.Series')
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.WOR1 as T3 WITH (nolock)`),'T1.DocEntry', 'T3.DocEntry')
      .distinct()
      .select([
        'T1.Docnum AS DO_NO',
        db.raw(`'PROD' ORDER_TYPE`),
        db.raw(`CASE 
          WHEN T1.[Type] = 'S' THEN  T3.Linenum 
          WHEN T1.[Type] = 'D' THEN  0 
        END AS LINE_NO`),
        db.raw('UPPER(T3.ItemCode) as SKU'),
        'T2.Seriesname AS SERIES'
      ])
      .modify((qb) => { 
        if(type) {
          db.where('T1.[Type]', type);
        }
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
      
      return result as IDoValidationDoc[];
    } catch (error: unknown) {
      logger.error(`Error in getPoDataSap : ${String(error)}`);
      throw error;
    }
  }

  static async getDoDataSap(
    trkType: trkTypeDocType,
    company: typedbName, 
    operator:  '='|'in'|'like'|'between', 
    docNum : string,  
    docNumTo: string | null
  ) : Promise<IDoColdspace[] | undefined>{
    try {
      const db      = this.db;
      const execSp  = execDo(trkType, 'do');
      
      if(!execSp) throw new AppError( `Unsupported transaction type: '${trkType}'. Only 'ITEM' is allowed for DO data retrieval.`, 400);

      const builder = db.raw(`EXEC ${execSp} @db= ? , @operator = ? , @docNum = ? , @docNumTo = ? `, [company, operator, docNum, docNumTo]);

      const result = await this.query(builder);

      return result;
    } catch (error: unknown) {
      logger.error(`Error in getDoDataSap : ${String(error)}`);
      throw error;
    }
  }

  static async getLocalDoData(
    docNums: Array<string | number>, 
    trkType: DoType[],
    series: Array<string>,
    company: typeCompany
  ) : Promise<ILocalDo[]> {  
    const db = this.db;  

    const query = db(`${this.TB_DO} as A`) 
    .select("A.DO_NO","A.ORDER_TYPE","A.LINE_NO","A.SKU", "A.COMPANY_ID", "A.QTY", "B.ismatch", "B.jo_status", "A.is_success", "A.name_file", "A.SERIES")
    .leftJoin(this.db.raw(`${this.TB_DN} as B (NOLOCK)`), function () {
      this.on("A.DO_NO", "=", "B.DO_NO")
        .andOn("A.ORDER_TYPE","B.ORDER_TYPE") 
        .andOn("A.SERIES", "=", "B.SERIES") 
    }) 
    .where("A.is_cancel", 0)
    .whereIn("A.DO_NO", docNums) 
    .andWhere("A.COMPANY_ID", company)
    .whereIn("A.ORDER_TYPE", trkType)
    .whereIn("A.SERIES", series)
    .orderBy("A.DO_NO", "asc");

    const result = await this.query(query);

    return result as ILocalDo[];
  }
 
  static async getLastUploadDo(
    docNums: string | number, 
    trkType: trkTypeDocType,
    series: string,
    company: typeCompany,
    compCode: typeCompCode
  ) : Promise<ILocalLastUploadDo> {  
    const db = this.db;  

    const query = db(`${this.TB_DO} as A`) 
    .select("A.DO_NO","A.ORDER_TYPE","A.created_by", "A.COMPANY_ID") 
    .where("A.is_cancel", 0)
    .where("A.DO_NO", docNums) 
    .andWhere("A.COMPANY_ID", company)
    .andWhere("A.ORDER_TYPE", trkType)
    .andWhere("A.SERIES", series)
    .andWhere("A.COMP_CODE", compCode) 
    .orderBy("A.created_at", "desc")
    .first()

    const result = await this.query(query);
    
    return result as ILocalLastUploadDo;
  }

  static replaceDoLocal(
    reset: IDOlocalKeyDelete[],
    data: IDoColdspace[],
    company: typeCompany,
    beforeCommit?: (trx: Knex.Transaction) => Promise<void>,
  ): Promise<IAffectedInsertDoLocal[]> {
    return this.replaceLocalDocuments({
      table: this.TB_DO,
      company,
      keys: reset.map(({ DO_NO, ORDER_TYPE, COMP_CODE }) => ({ DO_NO, ORDER_TYPE, COMP_CODE })),
      rows: data,
      returning: ['id', 'COMPANY_ID', 'DO_NO', 'ORDER_TYPE', 'DO_DATE', 'SITE', 'SKU'],
      removal: 'cancel',
      beforeCommit,
    });
  }

  static async headerDocumentDo(
    input: docUploadPayload
  ) : Promise<DoDocument|undefined> {
    try {
      const { docNum, companyId, orderType} = input;
      const db            = this.db;
      const headers       = db.from(this.TB_DO)
        .select('DO_NO', 'ORDER_TYPE')
        .max({
          STO_NO: 'STO_NO',
          DO_DATE: 'DO_DATE',
          DEL_DATE: 'DEL_DATE',
          SITE: 'SITE',
          SUP_SITE: 'SUP_SITE',
          CONSIGNEE_DESC: 'CONSIGNEE_DESC',
          OUTLETID: 'OUTLETID',
          created_at: 'created_at',
          series: 'series',
        })
        .where({ COMPANY_ID: companyId, is_cancel: 0, DO_NO: docNum, ORDER_TYPE: orderType })  
        .groupBy('DO_NO', 'ORDER_TYPE');

      const source = db.from('DoHeader as t1')
      .leftJoin(`ms_customer_cs as t2`,'t1.SITE', 't2.Ship_Point_ID');

      const documents = source.clone().select([
        't1.ORDER_TYPE as trkType',
        't1.DO_NO as docNum',
        't1.STO_NO as noReff',
        db.raw('CAST(t1.DO_DATE AS DATE) AS docDate'),
        db.raw('CAST(t1.DEL_DATE AS DATE) AS delDate'),
        't1.SITE as vendor',
        db.raw(`CASE
          WHEN t1.ORDER_TYPE IN ('smpl', 'rplc', 'prod') THEN CONCAT('VIRTUAL', '-', t1.SUP_SITE)
          ELSE t2.Ship_Point_Description
        END AS vendorName`),
        db.raw(`CASE
          WHEN t1.ORDER_TYPE IN ('smpl', 'rplc', 'prod') THEN CONCAT(t1.SUP_SITE, '-', t1.CONSIGNEE_DESC)
          ELSE t1.OUTLETID
        END AS shippment`),
        db.raw(`JSON_QUERY((
          SELECT
            s.COMP_CODE AS compCode,
            (
              SELECT TOP (1)
                dn.pl_np
              FROM ?? dn (NOLOCK)
              WHERE dn.DO_NO = s.DO_NO
                AND dn.ORDER_TYPE = s.ORDER_TYPE
                AND dn.COMP_CODE = s.COMP_CODE
            ) AS plNumber,
            CASE
              WHEN MAX(CAST(s.is_new_sku AS INT)) = 1 THEN 'Waiting Upload Sku'
              WHEN MAX(CAST(s.is_new_outlet AS INT)) = 1 THEN 'Waiting Upload Outlet'
              WHEN MAX(CASE WHEN s.is_success = 3 THEN 1 ELSE 0 END) = 1 THEN 'Failed'
              WHEN MAX(CASE WHEN s.is_success = 2 THEN 1 ELSE 0 END) = 1 THEN 'History Error'
              WHEN MIN(CASE WHEN s.is_success = 1 THEN 1 ELSE 0 END) = 1 THEN 'Success'
              ELSE 'Waiting'
            END AS uploadStatus,
            CASE
              WHEN EXISTS (
                SELECT 1 FROM ?? dn (NOLOCK)
                WHERE dn.DO_NO = s.DO_NO AND dn.ORDER_TYPE = s.ORDER_TYPE
                AND dn.COMP_CODE = s.COMP_CODE AND dn.jo_status = 3
              ) THEN 'Posted Sap'
              WHEN EXISTS (
                SELECT 1 FROM ?? dn (NOLOCK)
                WHERE dn.DO_NO = s.DO_NO AND dn.ORDER_TYPE = s.ORDER_TYPE
                AND dn.COMP_CODE = s.COMP_CODE AND dn.ismatch = 0
              ) THEN 'Partial / DN Not match'
              WHEN EXISTS (
                SELECT 1 FROM ?? dn (NOLOCK)
                WHERE dn.DO_NO = s.DO_NO AND dn.ORDER_TYPE = s.ORDER_TYPE
                AND dn.COMP_CODE = s.COMP_CODE AND dn.ismatch = 1
              ) THEN 'DN Arrived'
              ELSE 'Waiting DN'
            END AS dnStatus
          FROM ?? s
          WHERE s.DO_NO = t1.DO_NO AND s.ORDER_TYPE = t1.ORDER_TYPE
            AND s.is_cancel = 0 AND s.COMPANY_ID = ?
          GROUP BY s.DO_NO, s.ORDER_TYPE, s.COMP_CODE
          ORDER BY s.COMP_CODE
          FOR JSON PATH
        )) AS compStatus`, [this.TB_DN, this.TB_DN, this.TB_DN, this.TB_DN, this.TB_DO, companyId]),
        't1.created_at',
        db.raw(`(
          SELECT TOP (1) dn.doc_num
          FROM ?? dn (NOLOCK)
          WHERE dn.DO_NO = t1.DO_NO AND dn.ORDER_TYPE = t1.ORDER_TYPE
            AND dn.SERIES = t1.series
        ) AS sjNo`, [this.TB_DN]),
      ])
 
      const list    = db.with('DoHeader', headers).from(documents.as('documents')).first();

      const result = await this.query<DoDocumentRow | undefined>(list);
      if (!result) return undefined;
      
      const data = {
        ...result,
        compStatus: result.compStatus === null ? [] : JSON.parse(result.compStatus),
      }

      return data;
    } catch (error: unknown) { 
      logger.error(`Error in headerDocumentDo: ${error}`);
      throw error;
    } 
  }

  static async detailItemsDo(input: docUploadPayload): Promise<DoDetailItem[]> {
    const { companyId, docNum, orderType } = input;
    const query = this.db.raw(`
      WITH batch AS (
        SELECT
          d.DO_NO, d.ORDER_TYPE, d.COMP_CODE AS compCode,
          d.LINE_NO AS lineNum, d.SKU AS itemCode,
          CONVERT(DATE, CONCAT('20', LEFT(d.LOT, 2), '-', SUBSTRING(d.LOT, 3, 2), '-', RIGHT(d.LOT, 2)), 120) AS expDate,
          SUM(CAST(d.QTY AS decimal(18, 2))) AS qty,
          CASE WHEN n.LOT IS NOT NULL THEN
            CONVERT(DATE, CONCAT('20', LEFT(n.LOT, 2), '-', SUBSTRING(n.LOT, 3, 2), '-', RIGHT(n.LOT, 2)), 120)
          END AS expDateDn,
          SUM(CAST(ISNULL(n.QTY, 0) AS decimal(18, 2))) AS qtyDn
        FROM ?? AS d WITH (NOLOCK)
        LEFT JOIN ?? AS n WITH (NOLOCK)
          ON d.COMP_CODE = n.COMP_CODE AND d.DO_NO = n.DO_NO AND d.ORDER_TYPE = n.ORDER_TYPE
          AND d.LINE_NO = n.LineNum AND d.LOT = n.LOT
        WHERE d.is_cancel = 0 AND d.COMPANY_ID = ? AND d.DO_NO = ? AND d.ORDER_TYPE = ?
        GROUP BY d.DO_NO, d.ORDER_TYPE, d.COMP_CODE, d.LINE_NO, d.SKU, d.LOT, n.LOT

        UNION

        SELECT
          n.DO_NO, n.ORDER_TYPE, n.COMP_CODE AS compCode,
          n.LineNum AS lineNum, n.SKU AS itemCode,
          CASE WHEN d.LOT IS NOT NULL THEN
            CONVERT(DATE, CONCAT('20', LEFT(d.LOT, 2), '-', SUBSTRING(d.LOT, 3, 2), '-', RIGHT(d.LOT, 2)), 120)
          END AS expDate,
          SUM(CAST(d.QTY AS decimal(18, 2))) AS qty,
          CASE WHEN n.LOT IS NOT NULL THEN
            CONVERT(DATE, CONCAT('20', LEFT(n.LOT, 2), '-', SUBSTRING(n.LOT, 3, 2), '-', RIGHT(n.LOT, 2)), 120)
          END AS expDateDn,
          SUM(CAST(ISNULL(n.QTY, 0) AS decimal(18, 2))) AS qtyDn
        FROM ?? AS n WITH (NOLOCK)
        LEFT JOIN ?? AS d WITH (NOLOCK)
          ON n.COMP_CODE = d.COMP_CODE AND n.DO_NO = d.DO_NO AND n.ORDER_TYPE = d.ORDER_TYPE
          AND n.LineNum = d.LINE_NO AND n.LOT = d.LOT
          AND d.is_cancel = 0 AND d.COMPANY_ID = ?
        WHERE n.DO_NO = ? AND n.ORDER_TYPE = ? AND d.DO_NO IS NULL
        GROUP BY n.DO_NO, n.ORDER_TYPE, n.COMP_CODE, n.LineNum, n.SKU, n.LOT, d.LOT
      )
      SELECT
        d.COMP_CODE AS compCode, d.LINE_NO AS lineNum, d.SKU AS itemCode, i.ItemName AS itemName,
        SUM(CAST(d.QTY AS decimal(18, 2))) AS qty,
        SUM(CAST(ISNULL(n.QTY, 0) AS decimal(18, 2))) AS qtyDn,
        (
          SELECT b.DO_NO, b.ORDER_TYPE, b.compCode, b.lineNum, b.itemCode,
            b.expDate, b.qty, b.expDateDn, b.qtyDn
          FROM batch AS b
          WHERE b.DO_NO = d.DO_NO AND b.ORDER_TYPE = d.ORDER_TYPE AND b.lineNum = d.LINE_NO
            AND b.compCode = d.COMP_CODE AND b.itemCode = d.SKU
          FOR JSON PATH, INCLUDE_NULL_VALUES
        ) AS batches
      FROM ?? AS d WITH (NOLOCK)
      LEFT JOIN ?? AS n WITH (NOLOCK)
        ON d.COMP_CODE = n.COMP_CODE AND d.DO_NO = n.DO_NO AND d.ORDER_TYPE = n.ORDER_TYPE
        AND d.LINE_NO = n.LineNum
      INNER JOIN [WMS].dbo.Mst_Item AS i ON d.SKU = i.ItemCode
      WHERE d.is_cancel = 0 AND d.COMPANY_ID = ? AND d.DO_NO = ? AND d.ORDER_TYPE = ?
      GROUP BY d.DO_NO, d.ORDER_TYPE, d.COMP_CODE, d.LINE_NO, d.SKU, i.ItemName
      ORDER BY d.LINE_NO
    `, [
      this.TB_DO, this.TB_DN, companyId, docNum, orderType,
      this.TB_DN, this.TB_DO, companyId, docNum, orderType,
      this.TB_DO, this.TB_DN, companyId, docNum, orderType,
    ]);

    const rows = await this.query<(Omit<DoDetailItem, 'batches'> & { batches: string | null })[]>(query);
    return rows.map(({ batches, ...item }) => ({
      ...item,
      batches: batches ? JSON.parse(batches) : [],
    }));
  }

  static async checkProgressDo(signal?: AbortSignal) : Promise<IProgresCheckDo[]|undefined> {
    try {
      const db      = this.db;  
      const builder = db({ t1: this.TB_DO })
      .joinRaw(`
        LEFT JOIN (
          SELECT
            DO_NO,
            COMPANY_ID,
            COUNT(*) AS total_upload
          FROM ${this.TB_DO} (NOLOCK)
          WHERE name_file IS NOT NULL
            AND CAST(created_at AS DATE) > CAST(DATEADD(day,-7,GETDATE()) AS DATE)
            AND COMPANY_ID = 'pandurasa_id'
          GROUP BY DO_NO, COMPANY_ID
        ) t2 ON t1.DO_NO = t2.DO_NO
      `)
      .distinct()
      .select([
        "t1.COMP_CODE",
        "t1.DO_NO", 
        "t1.name_file",
        "t1.created_at", 
        "t1.is_success", 
        "t1.ORDER_TYPE", 
        "t1.is_cancel", 
        db.raw(`FORMAT(t1.created_at, 'dd-MM-yyyy HH:mm') created_at_time`), 
        "t1.is_new_sku", 
        "t1.is_new_outlet", 
        "t1.OUTLETID", 
        "t1.SERIES", 
        "t1.type",
        "t1.COMPANY_ID as companyId",
        db.raw(`case when t2.total_upload is null then 0 else t2.total_upload end total_upload`)
      ])
      .whereRaw(`(t1.is_success IN (0,3,4) OR t1.is_success IS NULL)`)
      .whereNotNull('t1.name_file') 
      .whereRaw('CAST(t1.created_at AS DATE) > CAST(DATEADD(day,-7,GETDATE()) AS DATE)')
      .where('t1.is_cancel', 0)
      .orderBy([
        { column: 't1.created_at', order: 'asc' },
        { column: 't1.DO_NO', order: 'desc' }
      ]);

      const result = await this.queryDocumentList<IProgresCheckDo>(builder, signal);
      
      return result;
    } catch (error: unknown) { 
      if (!signal?.aborted) logger.error(`Error in checkProgressDo: ${error}`);
      throw error;
    } 
  }

  static async updateStatusDo(
    trx: Knex | Knex.Transaction = this.db,
    input: IUpdateDoPayload
  ) {
    const uploadAt = input.uploadAt.replace(/^(\d{2})-(\d{2})-(\d{4}) /, '$3-$2-$1 ');
    
    const result = await trx(this.TB_DO)
    .where('DO_NO', input.docNum)
    .andWhere('name_file', input.fileName)
    .andWhere('ORDER_TYPE', input.trkType)
    .andWhere('COMPANY_ID', input.companyId)
    .andWhere('SERIES', input.series)
    .andWhereRaw('CONVERT(VARCHAR(16), created_at, 120) = ?', [uploadAt])
    .andWhere('is_cancel', 0)
    .update({
      is_success: input.isSuccess,
      updated_at: getToday('yyyy-mm-dd hh:mm:ss'),
      updated_by: input.userId,
      sftp_at: [1, 2].includes(input.isSuccess) ? getToday('yyyy-mm-dd hh:mm:ss') : null,
    });
    return result > 0;
  }

   
}

export default DoModel;
