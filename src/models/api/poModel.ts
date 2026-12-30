import BaseModel from './baseModel.js';
import logger from '../../config/logger.js';
import { HeaderPoDocument, IAffectedInsertPoLocal, IDetailItem, ILocalLastUploadPo, ILocalPo, IPoColdspace, IPOlocalKeyDelete, IPoValidationDoc, IProgresCheckPo, PoDocument } from '../../types/po.js';
import { typeCompany, typedbName, docUploadPayload, IUpdateDocPayload, trkTypeDocType, typeCompCode } from '../../types/base.js';
import type { LoadPoPayload } from '../../schemas/global.schema.js';
import { getToday } from '../../helper/date-helper.js';
import { Knex } from 'knex';

type PoHeader = Omit<PoDocument, 'compStatus' | 'grNo' | 'canSubmit'>;
type PoDetailRow = { position: number; compStatus: string | null; grNo: string | null; canSubmit: 0 | 1 };

class PoModel extends BaseModel {

  static async loadListPo(
    options: LoadPoPayload, 
    dbSap: typedbName, 
    signal?: AbortSignal
  ) {
    try {
      const db = this.db;
      const { companyId, page = 1, limit = 10, vendor, docDate, delDate, docNum, noReff } = options;

      const unpaged       = options.page === undefined && options.limit === undefined;
      const today         = getToday('yyyy-mm-dd');
      const dateFrom      = options.dateFrom ?? getToday('yyyy-mm-dd', today, {days: -30});
      const dateTo        = options.dateTo ?? today;
      const search        = options.search?.trim() ?? '';

      const hasDateRange  = options.dateFrom != null || options.dateTo != null;
      const useDateRange  = (docNum || noReff) ? hasDateRange : !vendor?.length && !docDate && !delDate && (search.length < 4 || hasDateRange);
      const dateFilter    = useDateRange ? 'AND t1.created_at >= CAST(? AS DATE) AND t1.created_at < DATEADD(day, 1, CAST(? AS DATE))' : '';
      const dateBindings  = useDateRange ? [dateFrom, dateTo] : [];

      const src = db.select('t1.*', 't2.numAtCard as noReff')
        .from(db.raw(`(
        SELECT t1.PO_NO, t1.PO_TYPE, t1.PO_DATE, t1.PO_DEL, t1.VENDOR, t1.VNAME,
          t1.SERIES, t1.created_at, 1 AS src_priority
        FROM ?? t1 WITH (NOLOCK)
        WHERE t1.COMPANY_ID = ? ${dateFilter}
        UNION ALL
        SELECT t1.PO_NO, t1.TRK_TYPE, t1.PO_DATE, t1.PO_DEL, t2.VENDOR, t2.VNAME,
          t2.SERIES, t1.created_at, 2 AS src_priority
        FROM ?? t1 WITH (NOLOCK)
        INNER JOIN ?? t2 WITH (NOLOCK) ON t1.PO_NO = t2.PO_NO
          AND t1.TRK_TYPE = t2.PO_TYPE AND t1.COMPANY_ID = t2.COMPANY_ID
        WHERE t1.COMPANY_ID = ? ${dateFilter}
          AND (t1.jo_status IS NULL OR t1.jo_status <> 3)
      ) t1`, [this.TB_PO, companyId, ...dateBindings, this.TB_GR, this.TB_PO, companyId, ...dateBindings]))
        .joinRaw(`LEFT JOIN [pksrv-sap].??.dbo.opor t2 WITH (NOLOCK)
          ON t1.PO_NO = t2.DocNum`, [dbSap]);

      if (docNum) {
        src.whereRaw("CONVERT(nvarchar(50), t1.PO_NO) LIKE ? ESCAPE '~'", [this.documentSearchPattern(docNum)]);
      }
      if (noReff) {
        src.whereRaw("t2.numAtCard LIKE ? ESCAPE '~'", [this.documentSearchPattern(noReff)]);
      }

      const headers = db.with('Src', src)
        .with('Ranked', db.raw(`
          SELECT *, ROW_NUMBER() OVER (
            PARTITION BY PO_NO, PO_TYPE, SERIES ORDER BY src_priority DESC, created_at DESC
          ) AS rn FROM Src
        `))
        .with('PoHeader', db.raw(`
          SELECT PO_NO, PO_TYPE, SERIES, PO_DATE, PO_DEL, VENDOR, VNAME, created_at, noReff
          FROM Ranked WHERE rn = 1
        `));

      const source = headers.from('PoHeader as t1');

      if (vendor?.length) source.whereIn('t1.VENDOR', vendor);
      if (docDate) source.where('t1.PO_DATE', docDate.replace(/-/g, ''));
      if (delDate) source.where('t1.PO_DEL', delDate.replace(/-/g, ''));

      if (search) {
        const pattern = this.documentSearchPattern(search);
        source.where(function () {
          this.whereRaw("CONVERT(nvarchar(50), t1.PO_NO) LIKE ? ESCAPE '~'", [pattern])
            .orWhereRaw("t1.VNAME LIKE ? ESCAPE '~'", [pattern])
            .orWhereRaw("t1.noReff LIKE ? ESCAPE '~'", [pattern]);
        });
      }


      const count = source.clone().select(db.raw('COUNT_BIG(*) AS totalRecord'));
      source.select(db.raw(`
        t1.PO_TYPE AS trkType, t1.PO_NO AS docNum, t1.SERIES AS series, t1.noReff,
        CAST(t1.PO_DATE AS DATE) AS docDate, CAST(t1.PO_DEL AS DATE) AS delDate,
        t1.VENDOR AS vendor, t1.VNAME AS vendorName, t1.created_at
      `));

      const sortBy = options.sortBy;
      if (sortBy === 'status' || sortBy === 'compCode') {
        // Match the first component in compStatus before paging.
        source.joinRaw(`OUTER APPLY (
          SELECT TOP (1) s.COMP_CODE AS compCode,
            CASE WHEN MAX(CAST(s.is_new_sku AS INT)) = 1 THEN 'Waiting Upload Sku'
              WHEN MAX(CASE WHEN s.is_success = 3 THEN 1 ELSE 0 END) = 1 THEN 'Failed'
              WHEN MAX(CASE WHEN s.is_success = 2 THEN 1 ELSE 0 END) = 1 THEN 'History Error'
              WHEN MIN(CASE WHEN s.is_success = 1 THEN 1 ELSE 0 END) = 1 THEN 'Success'
              ELSE 'Waiting' END AS status
          FROM ?? s WITH (NOLOCK)
          WHERE s.COMPANY_ID = ? AND s.PO_NO = t1.PO_NO AND s.PO_TYPE = t1.PO_TYPE AND s.SERIES = t1.SERIES
          GROUP BY s.COMP_CODE ORDER BY s.COMP_CODE
        ) firstComp`, [this.TB_PO, companyId]);
      }
      const columns: Partial<Record<LoadPoPayload['sortBy'], string>> = {
        companyId: 'docNum', uploadAt: 'created_at', docDelDate: 'delDate',
        status: 'firstComp.status', compCode: 'firstComp.compCode',
      };
      const column = columns[sortBy] ?? sortBy;
      source.orderBy(column, options.sortOrder);
      if (column !== 'docNum') source.orderBy('docNum');
      if (column !== 'trkType') source.orderBy('trkType');
      source.orderBy('t1.SERIES');
      if (!unpaged) source.offset((page - 1) * limit).limit(limit);

      const [data, counts] = await Promise.all([
        this.queryDocumentList<PoHeader>(source, signal),
        unpaged ? [] : this.queryDocumentList<{ totalRecord: number | string }>(count, signal),
      ]);
      const totalRecord = unpaged ? data.length : Number(counts[0].totalRecord);

      return {
        data,
        page,
        limit: unpaged ? data.length : limit,
        totalRecord,
        totalPage: unpaged ? Number(data.length > 0) : Math.ceil(totalRecord / limit),
      };
    } catch (error: unknown) {
      if (!signal?.aborted) logger.error(`Error in load List Po: ${String(error)}`);
      throw error;
    }
  }

  static async loadPoDetails(
    companyId: typeCompany, 
    rows: PoHeader[], 
    signal?: AbortSignal
  ): Promise<PoDocument[]> {
    if (!rows.length) return [];
    const db = this.db;
    const values = rows.map((_, index) => `(?, ?, ?, ${index})`).join(', ');
    const keys = rows.flatMap(row => [row.docNum, row.trkType, row.series]);
    const documents = db.from('PoHeader as t1').select(db.raw(`
        t1.position,
        JSON_QUERY((
          SELECT c.COMP_CODE AS compCode, c.wmsAsnNo, c.uploadStatus, c.grStatus
          FROM CompStatus c
          WHERE c.position = t1.position
          ORDER BY c.COMP_CODE FOR JSON PATH
        )) AS compStatus, gr.grNo, ISNULL(grs.canSubmit, 0) AS canSubmit
      `))
        .joinRaw('LEFT JOIN GrNoJson gr ON gr.PO_NO = t1.PO_NO AND gr.TRK_TYPE = t1.PO_TYPE')
        .joinRaw('LEFT JOIN GrSubmit grs ON grs.PO_NO = t1.PO_NO AND grs.TRK_TYPE = t1.PO_TYPE');

    const list = db.with('PoHeader', db.raw(`
      SELECT * FROM (VALUES ${values}) AS k(PO_NO, PO_TYPE, SERIES, position)
    `, keys))
        .with('GrItems', db.raw(`
          SELECT gr.PO_NO, gr.TRK_TYPE, gr.COMP_CODE, gr.WMS_ASN_NO, gr.jo_status,
            gr.ismatch, gr.QTYGR, gr.doc_num
          FROM ?? gr WITH (NOLOCK)
          INNER JOIN (SELECT DISTINCT PO_NO, PO_TYPE FROM PoHeader) po ON po.PO_NO = gr.PO_NO AND po.PO_TYPE = gr.TRK_TYPE
          WHERE gr.TRK_TYPE = 'ITEM' AND gr.COMPANY_ID = ?
        `, [this.TB_GR, companyId]))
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
            MAX(CASE WHEN jo_status <> 3 OR jo_status IS NULL THEN 1 ELSE 0 END) AS canSubmit
          FROM GrItems GROUP BY PO_NO, TRK_TYPE
        `))
        .with('PoStatus', db.raw(`
          SELECT po.position, s.PO_NO, s.PO_TYPE, s.COMP_CODE,
            MAX(CAST(s.is_new_sku AS INT)) AS max_new_sku,
            MAX(CASE WHEN s.is_success = 3 THEN 1 ELSE 0 END) AS has_failed,
            MAX(CASE WHEN s.is_success = 2 THEN 1 ELSE 0 END) AS has_history_error,
            MIN(CASE WHEN s.is_success = 1 THEN 1 ELSE 0 END) AS all_success,
            SUM(CAST(s.QTY AS decimal(18,2))) AS qty
          FROM ?? s WITH (NOLOCK)
          INNER JOIN PoHeader po ON po.PO_NO = s.PO_NO AND po.PO_TYPE = s.PO_TYPE AND po.SERIES = s.SERIES
          WHERE s.COMPANY_ID = ?
          GROUP BY po.position, s.PO_NO, s.PO_TYPE, s.COMP_CODE
        `, [this.TB_PO, companyId]))
        .with('CompStatus', db.raw(`
          SELECT d.position, d.COMP_CODE, a.wms_asn_no AS wmsAsnNo,
            CASE WHEN d.max_new_sku = 1 THEN 'Waiting Upload Sku'
              WHEN d.has_failed = 1 THEN 'Failed'
              WHEN d.has_history_error = 1 THEN 'History Error'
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
        .from(documents.as('documents'))
        .orderBy('position');

    const details = await this.queryDocumentList<PoDetailRow>(list, signal);
    return details.map(({ position, compStatus, grNo, canSubmit }) => ({
      ...rows[position],
      compStatus: compStatus ? JSON.parse(compStatus) : [],
      grNo: grNo ? JSON.parse(grNo) : [],
      canSubmit,
    }));
  }
  
  static async checkExistDocSap( 
    company: typedbName, 
    operator:  '='|'in'|'like'|'between', 
    docNum : string,  
    docNumTo: string | null, 
    compCode: string | null
  ) : Promise<IPoValidationDoc[] | undefined> {
    try {
      const db      = this.db;

      const builder  =  db(db.raw(`[PKSRV-SAP].[${company}].DBO.OPOR as T1 WITH (nolock)`))
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.NNM1 as T2 WITH (nolock)`), 'T1.Series', 'T2.Series')
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.POR1 as T3 WITH (nolock)`),'T1.DocEntry', 'T3.DocEntry')
      .innerJoin(db.raw(`[PKSRV-SAP].[${company}].DBO.OWHS as T4 WITH (nolock)`), function() {
        this.on('T3.WhsCode', 'T4.WhsCode')
        .andOnNotNull('T4.[Location]')
      })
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
      
      return result as IPoValidationDoc[];
    } catch (error: unknown) {
      logger.error(`Error in checkExistDocSap : ${String(error)}`);
      throw error;
    }
  }

  static async getPoDataSap(
    condition: string, 
    company: typedbName, 
    signal?: AbortSignal
  ) : Promise<IPoColdspace[]|undefined> {
    try {  
      const db      = this.db;
      const builder = db.raw(`EXEC sp_po_cs @condition= ? , @db= ?`, [condition, company]);
      const result = await this.queryDocumentList<IPoColdspace>(builder, signal);
 
      const data: IPoColdspace[] = result;

      return data as IPoColdspace[];
    } catch (error: unknown) {
      logger.error(`Error in getPoDataSap : ${String(error)}`);
      throw error;
    }
  }

  static async getLocalPoData(
    docNums: Array<string | number>, 
    company: typeCompany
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
 
  static replacePoLocal(
    reset: IPOlocalKeyDelete[],
    data: IPoColdspace[],
    company: typeCompany,
    beforeCommit?: (trx: Knex.Transaction) => Promise<void>,
  ): Promise<IAffectedInsertPoLocal[]> {
    return this.replaceLocalDocuments({
      table: this.TB_PO,
      company,
      keys: reset.map(({ PO_NO, PO_TYPE, COMP_CODE }) => ({ PO_NO, PO_TYPE, COMP_CODE })),
      rows: data,
      returning: ['id', 'COMPANY_ID', 'PO_NO', 'PO_DATE', 'vendor', 'SKU', 'SKU_1', 'PO_DEL'],
      removal: 'delete',
      beforeCommit,
    });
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
            when t1.is_success = 3 then 'Failed'
            when t1.is_success = 2 then 'History Error'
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
   
  static async detailItemsPo(
    input: docUploadPayload
  ) : Promise<IDetailItem[]|undefined>{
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
        db.raw('CAST(CAST(t1.QTY as decimal(18,2)) / NULLIF(CAST(t3.conversionTo as decimal(18,2)),0) as decimal(18,2)) qtyCtn'),
        db.raw('SUM(CASE WHEN t5.WMS_ASN_NO is null then 0 else t5.QTYGR end) qtyGr'),
        db.raw(`CAST(
          SUM(CASE WHEN t5.WMS_ASN_NO IS NULL THEN 0 ELSE t5.QTYGR END)
          / NULLIF(CAST(t3.conversionTo AS decimal(18,2)), 0)
          AS decimal(18,2)
        ) AS qtyGrCtn`),
        db.raw(`(
          SELECT 
            t5s.LINE_NO lineNum,
            t5s.SKU itemCode,
            t5s.QTYGR qtyGr,
            CAST(
              t5s.QTYGR
              / NULLIF(CAST(t3.conversionTo AS decimal(18,2)), 0)
              AS decimal(18,2)
            ) AS qtyGrCtn,
            CONVERT(DATE,CONCAT('20', LEFT(VFDAT,2), '-', SUBSTRING(VFDAT,3,2), '-', RIGHT(VFDAT,2)), 120) as expDate
          FROM ${this.TB_GR} t5s (nolock)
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

  static async checkUploadDoc(
    signal?: AbortSignal
  ) : Promise<IProgresCheckPo[]|undefined> {
    try {
      const db      = this.db;  
      const builder = db({ t1: this.TB_PO }) 
      .distinct()
      .select([
        "t1.COMP_CODE",
        "t1.PO_NO", 
        "t1.name_file",
        "t1.created_at", 
        "t1.is_success", 
        "t1.PO_TYPE",  
        db.raw(`FORMAT(t1.created_at, 'dd-MM-yyyy HH:mm') created_at_time`), 
        "t1.is_new_sku",   
        "t1.SERIES",  
        "t1.COMPANY_ID as companyId"  
      ])
      .whereRaw(`(t1.is_success IN (0,3,4) OR t1.is_success IS NULL)`)
      .whereNotNull('t1.name_file') 
      .whereRaw('CAST(t1.created_at AS DATE) > CAST(DATEADD(day,-7,GETDATE()) AS DATE)') 
      .orderBy([
        { column: 't1.created_at', order: 'asc' },
        { column: 't1.PO_NO', order: 'desc' }
      ]);

      const result = await this.queryDocumentList<IProgresCheckPo>(builder, signal);
      
      return result as IProgresCheckPo[];
    } catch (error: unknown) { 
      if (!signal?.aborted) logger.error(`Error in checkUploadDoc: ${error}`);
      throw error;
    } 
  }

  static async updateStatusDoc(
    trx: Knex | Knex.Transaction = this.db,
    input: IUpdateDocPayload
  ) {
    const uploadAt = input.uploadAt.replace(/^(\d{2})-(\d{2})-(\d{4}) /, '$3-$2-$1 ');
    
    const result = await trx(this.TB_PO)
    .where('PO_NO', input.docNum)
    .andWhere('name_file', input.fileName)
    .andWhere('PO_TYPE', input.trkType)
    .andWhere('COMPANY_ID', input.companyId)
    .andWhere('SERIES', input.series)
    .andWhereRaw('CONVERT(VARCHAR(16), created_at, 120) = ?', [uploadAt]) 
    .update({
      is_success: input.isSuccess,
      updated_at: getToday('yyyy-mm-dd hh:mm:ss'),
      updated_by: input.userId,
      sftp_at: [1, 2].includes(input.isSuccess) ? getToday('yyyy-mm-dd hh:mm:ss') : null,
    });
    return result > 0;
  }
  
  static async getLastUploadDoc(
    docNums: string | number, 
    trkType: trkTypeDocType,
    series: string,
    company: typeCompany,
    compCode: typeCompCode,
    signal?: AbortSignal
  ) : Promise<ILocalLastUploadPo | undefined> {  
    const db = this.db;  

    const query = db(`${this.TB_PO} as A`) 
    .select("A.PO_NO","A.PO_TYPE","A.created_by", "A.COMPANY_ID")  
    .where("A.PO_NO", docNums) 
    .andWhere("A.COMPANY_ID", company)
    .andWhere("A.PO_TYPE", trkType)
    .andWhere("A.SERIES", series)
    .andWhere("A.COMP_CODE", compCode) 
    .orderBy("A.created_at", "desc")
    .limit(1);

    return (await this.queryDocumentList<ILocalLastUploadPo>(query, signal))[0];
  }
   
}

export default PoModel;
