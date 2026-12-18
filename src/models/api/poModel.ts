import BaseModel from './baseModel.js'; 
import logger from '../../config/logger.js'; 
import { HeaderPoDocument, IAffectedInsertPoLocal, IDetailItem, ILoadPoDocuments, ILocalPo, IPoColdspace, IPOlocalKeyDelete, IPoValidationDoc, PoDocument } from '../../types/po.js';
import { companyIdType, companyDbType, docUploadPayload, ISummaryCount } from '../../types/base.js'; 
import type { LoadPoPayload } from '../../schemas/global.schema.js';

const documentDateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' });

class PoModel extends BaseModel {
  
  static async loadListPo(options: LoadPoPayload, signal?: AbortSignal): Promise<ILoadPoDocuments | undefined> {
    try {
      const db = this.db;
      const { companyId, page = 1, limit = 10 } = options;
      const unpaged = options.page === undefined && options.limit === undefined;
      const today = new Date();
      const dateFrom = options.dateFrom ?? documentDateFormat.format(today.getTime() - 7 * 86400000);
      const dateTo = options.dateTo ?? documentDateFormat.format(today);
      const headers = db.raw(`
        SELECT PO_NO, PO_TYPE, MAX(PO_DATE) AS PO_DATE, MAX(PO_DEL) AS PO_DEL,
          MAX(VENDOR) AS VENDOR, MAX(VNAME) AS VNAME, MAX(created_at) AS created_at
        FROM ?? WITH (NOLOCK)
        WHERE COMPANY_ID = ? AND created_at >= CAST(? AS DATE)
          AND created_at < DATEADD(day, 1, CAST(? AS DATE))
        GROUP BY PO_NO, PO_TYPE
      `, [this.TB_PO, companyId, dateFrom, dateTo]);

      const source = db.from('PoHeader as t1')
        .joinRaw(`LEFT JOIN [pksrv-sap].pandurasa_live.dbo.opor t2 WITH (NOLOCK)
          ON t1.PO_NO = t2.DocNum AND ? = 'pandurasa_id'
          LEFT JOIN [pksrv-sap].triboga.dbo.opor t3 WITH (NOLOCK)
          ON t1.PO_NO = t3.DocNum AND ? = 'triboga_id'`, [companyId, companyId]);

      if (options.search) {
        const pattern = this.documentSearchPattern(options.search);
        source.where(function () {
          this.whereRaw("CONVERT(nvarchar(50), t1.PO_NO) LIKE ? ESCAPE '~'", [pattern])
            .orWhereRaw("t1.VNAME LIKE ? ESCAPE '~'", [pattern])
            .orWhereRaw("t2.numAtCard LIKE ? ESCAPE '~'", [pattern])
            .orWhereRaw("t3.numAtCard LIKE ? ESCAPE '~'", [pattern]);
        });
      }

      const documents = source.clone().select(db.raw(`
        t1.PO_TYPE AS trkType, t1.PO_NO AS docNum, COALESCE(t2.numAtCard, t3.numAtCard) AS noReff,
        CAST(t1.PO_DATE AS DATE) AS docDate, CAST(t1.PO_DEL AS DATE) AS delDate,
        t1.VENDOR AS vendor, t1.VNAME AS vendorName,
        JSON_QUERY((
          SELECT c.COMP_CODE AS compCode, c.wmsAsnNo, c.uploadStatus, c.grStatus
          FROM CompStatus c
          WHERE c.PO_NO = t1.PO_NO AND c.PO_TYPE = t1.PO_TYPE
          ORDER BY c.COMP_CODE FOR JSON PATH
        )) AS compStatus, t1.created_at, gr.grNo, ISNULL(grs.canSubmit, 0) AS canSubmit
      `))
        .joinRaw('LEFT JOIN GrNoJson gr ON gr.PO_NO = t1.PO_NO AND gr.TRK_TYPE = t1.PO_TYPE')
        .joinRaw('LEFT JOIN GrSubmit grs ON grs.PO_NO = t1.PO_NO AND grs.TRK_TYPE = t1.PO_TYPE');

      const list = db.with('PoHeader', headers)
        .with('GrItems', db.raw(`
          SELECT gr.PO_NO, gr.TRK_TYPE, gr.COMP_CODE, gr.WMS_ASN_NO, gr.jo_status,
            gr.ismatch, gr.QTYGR, gr.doc_num
          FROM ?? gr WITH (NOLOCK)
          INNER JOIN PoHeader po ON po.PO_NO = gr.PO_NO AND po.PO_TYPE = gr.TRK_TYPE
          WHERE gr.TRK_TYPE = 'ITEM'
        `, [this.TB_GR]))
        .with('GrAgg', db.raw(`
          SELECT PO_NO, TRK_TYPE, COMP_CODE, MAX(WMS_ASN_NO) AS wms_asn_no,
            MAX(CASE WHEN jo_status = 3 THEN 1 ELSE 0 END) AS has_posted_sap,
            MAX(CASE WHEN ismatch = 0 THEN 1 ELSE 0 END) AS has_partial,
            MAX(CASE WHEN ismatch = 1 THEN 1 ELSE 0 END) AS has_full,
            SUM(QTYGR) AS qtyGr
          FROM GrItems GROUP BY PO_NO, TRK_TYPE, COMP_CODE
        `))
        .with('GrSubmit', db.raw(`
          SELECT PO_NO, TRK_TYPE,
            MIN(CASE WHEN jo_status <> 3 OR jo_status IS NULL THEN 1 ELSE 0 END) AS canSubmit
          FROM GrItems GROUP BY PO_NO, TRK_TYPE
        `))
        .with('PoStatus', db.raw(`
          SELECT s.PO_NO, s.PO_TYPE, s.COMP_CODE,
            MAX(CAST(s.is_new_sku AS INT)) AS max_new_sku,
            MAX(CASE WHEN s.is_success = 2 THEN 1 ELSE 0 END) AS has_failed,
            MIN(CASE WHEN s.is_success = 1 THEN 1 ELSE 0 END) AS all_success,
            SUM(CAST(s.QTY AS decimal(18,2))) AS qty
          FROM ?? s WITH (NOLOCK)
          INNER JOIN PoHeader po ON po.PO_NO = s.PO_NO AND po.PO_TYPE = s.PO_TYPE
          WHERE s.COMPANY_ID = ?
          GROUP BY s.PO_NO, s.PO_TYPE, s.COMP_CODE
        `, [this.TB_PO, companyId]))
        .with('CompStatus', db.raw(`
          SELECT d.PO_NO, d.PO_TYPE, d.COMP_CODE, a.wms_asn_no AS wmsAsnNo,
            CASE WHEN d.max_new_sku = 1 THEN 'Waiting Upload Sku'
              WHEN d.has_failed = 1 THEN 'Failed'
              WHEN d.all_success = 1 THEN 'Success'
              ELSE 'Waiting' END AS uploadStatus,
            CASE WHEN a.has_posted_sap = 1 AND d.qty = a.qtyGr THEN 'Posted Sap'
              WHEN a.has_posted_sap = 1 AND d.qty <> a.qtyGr THEN 'Posted Partial'
              WHEN a.has_partial = 1 THEN 'GR Partial'
              WHEN a.has_full = 1 THEN 'GR Arrived'
              ELSE 'Waiting GR' END AS grStatus
          FROM PoStatus d LEFT JOIN GrAgg a ON a.PO_NO = d.PO_NO
            AND a.TRK_TYPE = d.PO_TYPE AND a.COMP_CODE = d.COMP_CODE
        `))
        .with('GrNoJson', db.raw(`
          SELECT PO_NO, TRK_TYPE,
            JSON_QUERY('[' + STRING_AGG(CAST(doc_num AS NVARCHAR(MAX)), ',') + ']') AS grNo
          FROM (SELECT DISTINCT PO_NO, TRK_TYPE, doc_num FROM GrItems WHERE doc_num IS NOT NULL) u
          GROUP BY PO_NO, TRK_TYPE
        `))
        .from(documents.as('documents'));

      const sortColumns = {
        uploadAt: 'created_at',
        docDelDate: 'delDate',
        companyId: 'docNum',
        status: db.raw("JSON_VALUE(compStatus, '$[0].uploadStatus')"),
        compCode: db.raw("JSON_VALUE(compStatus, '$[0].compCode')"),
      };
      const column = sortColumns[options.sortBy as keyof typeof sortColumns] ?? options.sortBy;
      list.orderBy(column, options.sortOrder);
      if (column !== 'docNum') list.orderBy('docNum');
      if (column !== 'trkType') list.orderBy('trkType');

      type PoRow = Omit<PoDocument, 'compStatus' | 'grNo'> & {
        compStatus: string | null;
        grNo: string | null;
      };
      const count = source.clone().with('PoHeader', headers).select(db.raw('COUNT_BIG(*) AS totalRecord'));
      const [rows, counts] = await Promise.all([
        this.queryDocumentList<PoRow>(list.offset((page - 1) * limit).limit(limit), signal),
        unpaged ? [] : this.queryDocumentList<{ totalRecord: number | string }>(count, signal),
      ]);
      const data = rows.map(({ compStatus, grNo, ...row }) => ({
        ...row,
        compStatus: compStatus ? JSON.parse(compStatus) : [],
        grNo: grNo ? JSON.parse(grNo) : [],
      }));
      const totalRecord = unpaged ? data.length : Number(counts[0].totalRecord);
      return {
        data, page, limit: unpaged ? data.length : limit,
        totalRecord, totalPage: Math.ceil(totalRecord / limit),
      };
    } catch (error: unknown) {
      if (!signal?.aborted) logger.error(`Error in load List Po: ${String(error)}`);
      throw error;
    }
  }

  static async checkExistDocSap( 
    company: companyDbType, 
    operator:  '='|'in'|'like'|'between', 
    docNum : string,  
    docNumTo: string | null
  ) : Promise<IPoValidationDoc[] | undefined> {
    try {
      const db      = this.db;

      const builder  =  db(db.raw(`[PKSRV-SAP].[${company}].DBO.OPOR as T1 WITH (nolock)`))
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.NNM1 as T2 WITH (nolock)`), 'T1.Series', 'T2.Series')
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.POR1 as T3 WITH (nolock)`),'T1.DocEntry', 'T3.DocEntry')
      .distinct()
      .select([
        'T1.Docnum AS PO_NO',
        db.raw(`'ITEM' as PO_TYPE`),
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
      
      return result as IPoValidationDoc[];
    } catch (error: unknown) {
      logger.error(`Error in getPoDataSap : ${String(error)}`);
      throw error;
    }
  }

  static async getPoDataSap(
    condition: string, 
    company: companyDbType
  ) : Promise<IPoColdspace[]|undefined> {
    try { 
      const result = await this.db.raw(`
        EXEC sp_po_cs 
        @condition = ?, 
        @db = ? `, 
        [condition, company]);

      const data: IPoColdspace[] = result;

      return data as IPoColdspace[];
    } catch (error: unknown) {
      logger.error(`Error in getPoDataSap : ${String(error)}`);
      throw error;
    }
  }

  static async getLocalPoData(
    docNums: Array<string | number>, 
    company: companyIdType
  ) : Promise<ILocalPo[]> {  
    const db = this.db;  

    const query = db(`${this.TB_PO} as A`)
      .distinct()
      .select("A.PO_NO","A.LINE_NO","A.SKU", "A.COMPANY_ID", "A.QTY","B.ismatch", "B.jo_status", "a.is_success", "a.name_file")
      .leftJoin(this.db.raw(`${this.TB_GR} as B (NOLOCK)`), function () {
        this.on("A.PO_NO", "=", "B.PO_NO")
          .andOn(
            "A.PO_DATE",
            "=",
            db.raw("FORMAT(B.PO_DATE, 'yyyyMMdd')")
          )
          .andOn("A.VENDOR", "=", "B.VENDOR")
          .andOn("A.PO_TYPE", "=", "B.TRK_TYPE")
          .andOn("A.SKU", "=", "B.SKU");
      }) 
      .whereIn("A.PO_NO", docNums) 
      .andWhere("A.COMPANY_ID", company)
      .orderBy("A.PO_NO", "asc");

    const result = await this.query(query);

    return result  
  }
 
  static async insertPoLocal(data: IPoColdspace[]): Promise<IAffectedInsertPoLocal[]|null> {
    try {
      const query = this.db(this.TB_PO).insert(data).returning(['id', 'COMPANY_ID' ,'PO_NO', 'PO_DATE', 'vendor', 'SKU', 'SKU_1', 'PO_DEL']);

      return query;
    } catch (error: unknown) {
      console.error("Error running insert PO Log:", error);
      return null;
    } 
  }

  static async deletePoLocal(input: IPOlocalKeyDelete[], company: companyIdType) {
    try {
      if (!input?.length) return 0;
      return await this.db(this.TB_PO)
      .where('COMPANY_ID', company)
      .andWhere(function () {
        for (const r of input) {
          this.orWhere(function () {
            this.where('PO_NO', r.PO_NO)
              .andWhere('PO_TYPE', r.PO_TYPE)
              .andWhere('COMP_CODE', r.COMP_CODE);
          });
        }
      })
      .del(); 
    } catch (error: unknown) {
      console.error("Error running delete PO Log:", error);
      return null;
    } 
  }

  static async headerDocumentPo(
    input: docUploadPayload
  ) 
  : Promise<HeaderPoDocument|undefined> {
    try {
      const { docNum, companyId, orderType} = input;

      const builder = this.db.from(`dbo.${this.TB_PO} as t1`)
      .modify((qb) => {
        if(companyId === 'pandurasa_id'){
          qb.leftJoin("[pksrv-sap].pandurasa_live.dbo.opor as t2", "t1.PO_NO", "t2.docNum")
        }
        if(companyId === 'triboga_id') {
          qb.leftJoin("[pksrv-sap].triboga.dbo.opor as t2", "t1.PO_NO", "t2.docNum")
        }
        if(companyId === 'tsap3_id') {
          qb.leftJoin("[pksrv-sap].[tsap3].dbo.opor as t2", "t1.PO_NO", "t2.docNum")
        }
      })
      .distinct()
      .select([ 
        this.db.raw(`
          case 
            when t1.is_new_sku = 1 then 'Waiting Upload Sku'
            when t1.is_success = 3 then 'Waiting'
            when t1.is_success = 2 then 'Failed'
            when t1.is_success = 1 then 'Success'
            else 'Waiting'
          end status
        `),
        this.db.raw(`
          CASE 
            WHEN t1.COMPANY_ID = 'pandurasa_id' then 'Pandurasa Kharisma'
            WHEN t1.COMPANY_ID = 'triboga_id' then 'Tri Boga'
            ELSE 'Other'
          END companyId
        `),
        `t1.COMP_CODE as compCode`,
        `t1.PO_NO as docNum`,
        `t1.PO_TYPE as trkType`,
        this.db.raw(`CONVERT(date, CONVERT(varchar(8), t1.PO_DATE), 112) docDate`),
        this.db.raw(`CONVERT(date, CONVERT(varchar(8), t1.PO_DEL), 112) docDelDate`),
        `t1.VENDOR as vendor`,
        `t1.VNAME as vendorName`,
        `t2.numAtCard as noReff`,
        this.db.raw(`MAX(t1.Created_at) as uploadAt`),
        this.db.raw('COUNT(DISTINCT t1.SKU) totalSku')
      ])
      .where('t1.COMPANY_ID', companyId)
      .andWhere("t1.PO_NO", docNum)
      .andWhere("t1.PO_TYPE", orderType)
      .groupBy(
        "t1.is_new_sku",
        "t1.is_success",
        "t1.COMPANY_ID",
        "t1.COMP_CODE",
        "t1.PO_NO",
        "t1.PO_TYPE",
        "t1.PO_DATE",
        "t1.PO_DEL",
        "t1.VENDOR",
        "t1.VNAME",
        "t2.numAtCard"
      )
      .first();

      const result = await this.query(builder);

      return result as HeaderPoDocument;
    } catch (error: unknown) { 
      logger.error(`Error in headerDocumentPo: ${error}`);
      throw error;
    } 
  }
   
  static async detailItemsPo(input: docUploadPayload) : Promise<IDetailItem[]|undefined>{
    try {
      const { docNum, companyId, orderType} = input;
      const db      = this.db;

      const builder = db.from(`dbo.${this.TB_PO} as t1`) 
      .leftJoin(`[WMS].dbo.Mst_Item as t2`, "t1.SKU", "t2.itemCode")
      .leftJoin(`[WMS].dbo.View_Mst_ItemUomConversion as t3`, "t1.SKU", "t3.itemCode")
      .leftJoin(`dbo.${this.TB_GR} as t5`, function () {
        this.on(`t1.PO_NO`, "=", "t5.PO_NO")
        .andOn("t1.PO_TYPE", "t5.TRK_TYPE")
        .andOn("t1.LINE_NO", "T5.LINE_NO")
      })
      .distinct()
      .select([        
        't1.LINE_NO as lineNum',
        't1.SKU as itemCode',
        't2.itemName',
        't1.QTY as qty',
        db.raw('CAST(CAST(t1.QTY as decimal(18,2)) / NULLIF(CAST(t3.conversionTo as decimal(18,2)),1) as decimal(18,2)) qtyCtn'),
        db.raw('SUM(CASE WHEN t5.WMS_ASN_NO is null then 0 else t5.QTYGR end) qtyGr'),
        db.raw(`CAST(
          SUM(CASE WHEN t5.WMS_ASN_NO IS NULL THEN 0 ELSE t5.QTYGR END)
          / NULLIF(CAST(t3.conversionTo AS decimal(18,2)), 1)
          AS decimal(18,2)
        ) AS qtyGrCtn`),
        db.raw(`(
          SELECT 
            t5s.LINE_NO lineNum,
            t5s.SKU itemCode,
            t5s.QTYGR qtyGr,
            CAST(
              t5s.QTYGR
              / NULLIF(CAST(t3.conversionTo AS decimal(18,2)), 1)
              AS decimal(18,2)
            ) AS qtyGrCtn,
            CONVERT(DATE,CONCAT('20', LEFT(VFDAT,2), '-', SUBSTRING(VFDAT,3,2), '-', RIGHT(VFDAT,2)), 120) as expDate
          FROM ${this.TB_GR} t5s 
          left join [WMS].dbo.View_Mst_ItemUomConversion t4s on t5s.SKU = t4s.itemCode
          WHERE 
            t5s.PO_NO = t1.PO_NO and 
            t5s.TRK_TYPE = t1.PO_TYPE and 
            t5s.LINE_NO = t1.LINE_NO and 
            t5s.SKU = t1.SKU
          FOR JSON PATH
          ) AS batches`
        )
      ])
      .where('t1.COMPANY_ID', companyId)
      .andWhere("t1.PO_NO", docNum)
      .andWhere("t1.PO_TYPE", orderType)
      .groupBy(
       't1.PO_NO', 
       't1.LINE_NO', 
       't1.SKU', 
       't2.itemName', 
       't3.conversionTo', 
       't1.QTY', 
       't1.PO_TYPE'
      );

      const result = await this.query(builder);

      return result as IDetailItem[];
    } catch (error: unknown) { 
      logger.error(`Error in headerDocumentPo: ${error}`);
      throw error;
    } 
  }

  static async countSummaryPo(companyId: companyIdType) : Promise<ISummaryCount> {
    try {
      const db      = this.db;
      const builder = db.raw(`
        SELECT
          COUNT(DISTINCT CASE WHEN CAST(created_at AS date) = CAST(GETDATE() AS date) THEN CONCAT(PO_NO, '|', PO_TYPE) END) AS today,
          COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -7, GETDATE()) AS date) THEN CONCAT(PO_NO, '|', PO_TYPE) END) AS last7Days,
          COUNT(DISTINCT CASE WHEN created_at >= CAST(DATEADD(day, -30, GETDATE()) AS date) THEN CONCAT(PO_NO, '|', PO_TYPE) END) AS last30Days
        FROM ??
        WHERE COMPANY_ID = ? 
          AND is_success = 1
          AND created_at >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)   
          AND created_at <  DATEADD(month, 1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1));   
      `, [this.TB_PO, companyId]);

      const result = await this.query(builder);
        
      return result as ISummaryCount;
    } catch (error: unknown) { 
      logger.error(`Error in countSummaryPo: ${error}`);
      return {
        today: 0, 
        last7Days:0,
        last30Days:0
      } as ISummaryCount;
    } 
  }
  

}

export default PoModel;
