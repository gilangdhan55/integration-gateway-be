import BaseModel from './baseModel.js';
import type { LoadCombinePayload } from '../../schemas/global.schema.js';
import type { CombineDocument, DocumentBatchRowDn, DocumentBatchRowGr, ILoadCombineDocuments } from '../../types/combine.js';
import { docUploadPayload } from '../../types/base.js';

type CombineRow = Omit<CombineDocument, 'compStatus'> & { compStatus: string | null };

class CombineModel extends BaseModel {

  static async loadListData(
    options: LoadCombinePayload, 
    signal?: AbortSignal
  ): Promise<ILoadCombineDocuments> {
    const db        = this.db;
    const dateFrom  = options.dateFrom ? '>= CONVERT(date, ?, 23)' : '> DATEADD(day, -30, CAST(GETDATE() AS date))';
    const dateTo    = options.dateTo ? 'CONVERT(date, ?, 23)' : 'CAST(GETDATE() AS date)';

    const sql = `
      WITH doc AS (
        SELECT ASN_DOC_NO docNum, ASN_TYPE trkType,
          CASE
            WHEN ASN_TYPE = 'RPLC' THEN 'Tukar Guling'
            WHEN ASN_TYPE = 'PROD' THEN 'Produksi'
          END trkDesc,
          CAST(MAX(ASN_DATE) AS date) docDate, CAST(MAX(ETA) AS date) delDate, MAX(COMPANY_ID) companyId, MAX(GENCOMM) remarks, MAX(SERIES) series, MAX(created_at) uploadAt
        FROM ?? WITH (NOLOCK)
        WHERE COMPANY_ID = ? AND ASN_TYPE IN ('PROD', 'RPLC')
          AND CAST(created_at AS DATE) ${dateFrom}
          AND CAST(created_at AS DATE) < DATEADD(day, 1, ${dateTo})
        GROUP BY ASN_DOC_NO, ASN_TYPE
      ),
      DnAgg AS (
        SELECT dn.DO_NO docNum, dn.ORDER_TYPE trkType, dn.COMP_CODE compCode,
          MAX(dn.pl_np) AS pl_np,
          MAX(CASE WHEN dn.jo_status = 3 THEN 1 ELSE 0 END) AS has_posted_sap,
          MAX(dn.doc_num) issueNo
        FROM ?? dn WITH (NOLOCK)
	      inner join doc on dn.DO_NO = doc.docNum and dn.ORDER_TYPE = doc.trkType and dn.COMPANY_ID = doc.companyId
        WHERE ORDER_TYPE IN ('PROD', 'RPLC') AND dn.COMPANY_ID = ?
        GROUP BY dn.DO_NO, dn.ORDER_TYPE, dn.COMP_CODE
      ),
      GrAgg AS (
        SELECT gr.PO_NO docNum, gr.TRK_TYPE trkType, gr.COMP_CODE compCode,
          MAX(gr.WMS_ASN_NO) AS wmsAsnNO,
          MAX(CASE WHEN gr.jo_status = 3 THEN 1 ELSE 0 END) AS has_posted_sap,
          MAX(gr.doc_num) receiptNo
        FROM ?? gr WITH (NOLOCK)
	      inner join doc on gr.PO_NO = doc.docNum and gr.TRK_TYPE = doc.trkType
        WHERE TRK_TYPE IN ('PROD', 'RPLC') AND gr.COMPANY_ID = ?
        GROUP BY gr.PO_NO, gr.TRK_TYPE, gr.COMP_CODE
      ),
      DocStatus AS (
        SELECT s.ASN_DOC_NO docNum, s.ASN_TYPE trkType, s.COMP_CODE compCode,
          MAX(CASE WHEN s.is_success = 2 THEN 1 ELSE 0 END) AS has_failed_asn,
          MIN(CASE WHEN s.is_success = 1 THEN 1 ELSE 0 END) AS all_success_asn,
          MAX(CASE WHEN d.is_success = 2 THEN 1 ELSE 0 END) AS has_failed_do,
          MIN(CASE WHEN d.is_success = 1 THEN 1 ELSE 0 END) AS all_success_do
        FROM ?? s WITH (NOLOCK) 
	      inner join doc on s.ASN_DOC_NO = doc.docNum and s.ASN_TYPE = doc.trkType and s.COMPANY_ID = doc.companyId
        LEFT JOIN ?? d WITH (NOLOCK) ON s.ASN_DOC_NO = d.DO_NO AND s.ASN_TYPE = d.ORDER_TYPE
          AND d.is_cancel = 0 AND s.COMPANY_ID = d.COMPANY_ID
        WHERE s.COMPANY_ID = ? AND s.ASN_TYPE IN ('PROD', 'RPLC')
        GROUP BY s.ASN_DOC_NO, s.ASN_TYPE, d.DO_NO, d.ORDER_TYPE, s.COMP_CODE
      ),
      CompStatus AS (
        SELECT d.docNum, d.trkType, d.compCode, a.pl_np AS plNumber, b.wmsAsnNO,
          CASE
            WHEN d.has_failed_asn = 1 THEN 'Failed'
            WHEN d.all_success_asn = 1 THEN 'Success'
            ELSE 'Waiting'
          END AS uploadStatusAsn,
          CASE
            WHEN d.has_failed_do = 1 THEN 'Failed'
            WHEN d.all_success_do = 1 THEN 'Success'
            ELSE 'Waiting'
          END AS uploadStatusDo,
          CASE 
            WHEN a.has_posted_sap = 1 or b.has_posted_sap = 1 THEN 'Posted Sap'
            WHEN a.pl_np IS NOT NULL THEN 'DN Arrived'
            ELSE 'Waiting DN'
          END AS dnStatus,
          CASE
            WHEN b.has_posted_sap = 1 THEN 'Posted Sap'
            WHEN b.wmsAsnNO IS NOT NULL THEN 'GR Arrived'
            ELSE 'Waiting GR'
          END AS grStatus,
          a.issueNo, b.receiptNo
        FROM DocStatus d
        LEFT JOIN DnAgg a ON a.docNum = d.docNum AND a.trkType = d.trkType AND a.compCode = d.compCode
        LEFT JOIN GrAgg b ON b.docNum = d.docNum AND b.trkType = d.trkType AND b.compCode = d.compCode
      ),
      HeaderKey AS (
        SELECT DISTINCT docNum, trkType FROM CompStatus
      ),
      CompJsonRow AS (
        SELECT c.docNum, c.trkType, c.compCode,
          (
            SELECT c.compCode, c.wmsAsnNO, c.plNumber, c.uploadStatusDo, c.uploadStatusAsn,
              c.dnStatus, c.grStatus,
              c.docNum, c.issueNo, c.receiptNo
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES
          ) AS objJson
        FROM CompStatus c
      ),
      CompJson AS (
        SELECT r.docNum, r.trkType,
          JSON_QUERY('[' + STRING_AGG(r.objJson, ',')
            WITHIN GROUP (ORDER BY r.compCode) + ']') AS compStatus
        FROM CompJsonRow r
        GROUP BY r.docNum, r.trkType
      ),
      documents AS (
        SELECT t1.docNum, t1.trkType, t1.trkDesc, t1.docDate, t1.delDate,
          t1.remarks, t1.series, t1.uploadAt, t2.compStatus
        FROM doc t1
        LEFT JOIN CompJson t2 ON t1.docNum = t2.docNum AND t1.trkType = t2.trkType
      )
    `;
    const bindings = [this.TB_ASN, options.companyId];
    if (options.dateFrom) bindings.push(options.dateFrom);
    if (options.dateTo) bindings.push(options.dateTo);
    bindings.push(
      this.TB_DN, options.companyId, this.TB_GR, options.companyId,
      this.TB_ASN, this.TB_DO, options.companyId,
    );

    let filter = '';
    if (options.search) {
      filter = `
        WHERE CONVERT(nvarchar(50), docNum) LIKE ? ESCAPE '~'
          OR CONVERT(char(10), docDate, 23) LIKE ? ESCAPE '~'
          OR series LIKE ? ESCAPE '~'
          OR remarks LIKE ? ESCAPE '~'
          OR trkDesc LIKE ? ESCAPE '~'
      `;
      const pattern = this.documentSearchPattern(options.search);
      bindings.push(pattern, pattern, pattern, pattern, pattern);
    }

    const { page = 1, limit = 10, sortBy, sortOrder } = options;
    const direction     = sortOrder === 'asc' ? 'ASC' : 'DESC';
    const orderColumns  = [sortBy, ...['docNum', 'trkType'].filter(column => column !== sortBy)];
    
    const list = db.raw(`
      ${sql}
      SELECT * FROM documents ${filter}
      ORDER BY ?? ${direction}${orderColumns.slice(1).map(() => ', ??').join('')}
      OFFSET ? ROWS FETCH NEXT ? ROWS ONLY
    `, [...bindings, ...orderColumns, (page - 1) * limit, limit]);

    const count = db.raw(`${sql} SELECT COUNT_BIG(*) AS totalRecord FROM documents ${filter}`, bindings);

    const [rows, counts] = await Promise.all([
      this.queryDocumentList<CombineRow>(list, signal),
      this.queryDocumentList<{ totalRecord: number | string }>(count, signal),
    ]);
    const data: CombineDocument[] = rows.map(({ compStatus, ...row }) => ({
      ...row,
      compStatus: compStatus ? JSON.parse(compStatus) : [],
    }));
    const totalRecord = Number(counts[0].totalRecord);

    return { data, page, limit, totalRecord, totalPage: Math.ceil(totalRecord / limit) };
  }

  static async detailHeader(
    input: docUploadPayload
  ): Promise<CombineDocument | undefined> {
    const { docNum, companyId, orderType } = input;
    const db      = this.db;
  
    const raw = `
    WITH doc AS (
      SELECT 
        TOP(1)
        ASN_DOC_NO docNum, ASN_TYPE trkType,
        CASE
          WHEN ASN_TYPE = 'RPLC' THEN 'Tukar Guling'
          WHEN ASN_TYPE = 'PROD' THEN 'Produksi'
        END trkDesc, CAST(MAX(ASN_DATE) AS date) docDate, CAST(MAX(ETA) AS date) delDate, MAX(COMPANY_ID) companyId, MAX(GENCOMM) remarks, MAX(SERIES) series, MAX(created_at) uploadAt
      FROM ?? WITH (NOLOCK)
      WHERE COMPANY_ID = ? AND ASN_TYPE = ? AND ASN_DOC_NO = ?
      GROUP BY ASN_DOC_NO, ASN_TYPE
    ),
    DnAgg AS (
      SELECT 
        dn.DO_NO docNum, dn.ORDER_TYPE trkType, dn.COMP_CODE compCode, MAX(dn.pl_np) AS pl_np, MAX(CASE WHEN dn.jo_status = 3 THEN 1 ELSE 0 END) AS has_posted_sap, MAX(dn.doc_num) issueNo
      FROM ?? dn WITH (NOLOCK)
      inner join doc on dn.DO_NO = doc.docNum and dn.ORDER_TYPE = doc.trkType and dn.COMPANY_ID = doc.companyId
      GROUP BY dn.DO_NO, dn.ORDER_TYPE, dn.COMP_CODE
    ),
    GrAgg AS (
      SELECT 
        gr.PO_NO docNum, gr.TRK_TYPE trkType, gr.COMP_CODE compCode, MAX(gr.WMS_ASN_NO) AS wmsAsnNO, MAX(CASE WHEN gr.jo_status = 3 THEN 1 ELSE 0 END) AS has_posted_sap, MAX(gr.doc_num) receiptNo
      FROM ?? gr WITH (NOLOCK)
      inner join doc on gr.PO_NO = doc.docNum and gr.TRK_TYPE = doc.trkType and gr.COMPANY_ID = doc.companyId 
      GROUP BY gr.PO_NO, gr.TRK_TYPE, gr.COMP_CODE
    ),
    DocStatus AS (
      SELECT 
        s.ASN_DOC_NO docNum, s.ASN_TYPE trkType, s.COMP_CODE compCode, MAX(CASE WHEN s.is_success = 2 THEN 1 ELSE 0 END) AS has_failed_asn, MIN(CASE WHEN s.is_success = 1 THEN 1 ELSE 0 END) AS all_success_asn, MAX(CASE WHEN d.is_success = 2 THEN 1 ELSE 0 END) AS has_failed_do, MIN(CASE WHEN d.is_success = 1 THEN 1 ELSE 0 END) AS all_success_do
      FROM ?? s WITH (NOLOCK)
      inner join doc on s.ASN_DOC_NO = doc.docNum and s.ASN_TYPE = doc.trkType and s.COMPANY_ID = doc.companyId
      LEFT JOIN ?? d WITH (NOLOCK) ON s.ASN_DOC_NO = d.DO_NO
      AND s.ASN_TYPE = d.ORDER_TYPE
      AND d.is_cancel = 0
      AND s.COMPANY_ID = d.COMPANY_ID 
      GROUP BY s.ASN_DOC_NO, s.ASN_TYPE, d.DO_NO, d.ORDER_TYPE, s.COMP_CODE
    ),
    CompStatus AS (
      SELECT
        d.docNum, d.trkType, d.compCode, a.pl_np AS plNumber, b.wmsAsnNO,
        CASE
          WHEN d.has_failed_asn = 1 THEN 'Failed'
          WHEN d.all_success_asn = 1 THEN 'Success'
          ELSE 'Waiting'
        END AS uploadStatusAsn,
        CASE
          WHEN d.has_failed_do = 1 THEN 'Failed'
          WHEN d.all_success_do = 1 THEN 'Success'
          ELSE 'Waiting'
        END AS uploadStatusDo,
        CASE
          WHEN a.has_posted_sap = 1 or b.has_posted_sap = 1 THEN 'Posted Sap'
          WHEN a.pl_np IS NOT NULL THEN 'DN Arrived'
          ELSE 'Waiting DN'
        END AS dnStatus,
        CASE
          WHEN b.has_posted_sap = 1 THEN 'Posted Sap'
          WHEN b.wmsAsnNO IS NOT NULL THEN 'GR Arrived'
          ELSE 'Waiting GR'
        END AS grStatus,
        a.issueNo,
        b.receiptNo
      FROM DocStatus d
      LEFT JOIN DnAgg a ON a.docNum = d.docNum AND a.trkType = d.trkType AND a.compCode = d.compCode
      LEFT JOIN GrAgg b ON b.docNum = d.docNum AND b.trkType = d.trkType AND b.compCode = d.compCode
    ),
    HeaderKey AS (
      SELECT DISTINCT docNum, trkType
      FROM CompStatus
    ),
    CompJsonRow AS (
      SELECT
        c.docNum,
        c.trkType,
        c.compCode,
        (
          SELECT c.compCode, c.wmsAsnNO, c.plNumber, c.uploadStatusDo, c.uploadStatusAsn, c.dnStatus, c.grStatus, c.docNum, c.issueNo, c.receiptNo
          FOR JSON
          PATH,
          WITHOUT_ARRAY_WRAPPER,
          INCLUDE_NULL_VALUES
        ) AS objJson
      FROM
        CompStatus c
    ),
    CompJson AS (
      SELECT
        r.docNum,
        r.trkType,
        JSON_QUERY(
          '[' + STRING_AGG(r.objJson, ',') WITHIN GROUP (
            ORDER BY
              r.compCode
          ) + ']'
        ) AS compStatus
      FROM CompJsonRow r
      GROUP BY r.docNum, r.trkType
    ),
    documents AS (
      SELECT t1.docNum, t1.trkType, t1.trkDesc, t1.docDate, t1.delDate, t1.remarks, t1.series, t1.uploadAt, t2.compStatus
      FROM doc t1
      LEFT JOIN CompJson t2 ON t1.docNum = t2.docNum
      AND t1.trkType = t2.trkType
    )
    SELECT * FROM documents  `;
      
    const [row] = await this.query<CombineRow[]>(db.raw(raw, [
      this.TB_ASN, companyId, orderType, docNum, this.TB_DN, this.TB_GR, this.TB_ASN, this.TB_DO,
    ]));

    if (!row) return undefined;

    return {
      ...row,
      compStatus: row.compStatus ? JSON.parse(row.compStatus) : [],
    };
  }

  static async detailGritem(input: docUploadPayload): Promise<DocumentBatchRowGr[]> {
    const { companyId, orderType, docNum } = input;
    type GrRow = Omit<DocumentBatchRowGr, 'batches'> & { batches: string };
    const rows = await this.query<GrRow[]>(this.db.raw(`
      WITH asn AS (
        SELECT ASN_DOC_NO AS docNum, ASN_TYPE AS trkType, COMP_CODE AS compCode,
          LINE_NO AS lineNum, SKU AS itemCode, SUM(CAST(QTY AS decimal(18,2))) AS qty
        FROM ?? WITH (NOLOCK)
        WHERE COMPANY_ID = ? AND ASN_TYPE = ? AND ASN_DOC_NO = ?
        GROUP BY ASN_DOC_NO, ASN_TYPE, COMP_CODE, LINE_NO, SKU
      ),
      batch AS (
        SELECT a.lineNum, a.itemCode, a.compCode,
          SUM(CAST(g.QTYGR AS decimal(18,2))) AS qtyGr,
          CONVERT(varchar(10), TRY_CONVERT(date, '20' + LEFT(g.VFDAT, 4) + RIGHT(g.VFDAT, 2), 112), 120) AS expDateGr
        FROM asn a
        LEFT JOIN ?? g WITH (NOLOCK) ON a.compCode = g.COMP_CODE AND a.docNum = g.PO_NO
          AND a.trkType = g.TRK_TYPE AND a.lineNum = g.LINE_NO AND g.COMPANY_ID = ?
        GROUP BY a.lineNum, a.itemCode, a.compCode, g.VFDAT
      ),
      items AS (
        SELECT docNum, trkType, lineNum, itemCode, SUM(qty) AS qty
        FROM asn
        GROUP BY docNum, trkType, lineNum, itemCode 
      )
      SELECT i.docNum, i.trkType, i.lineNum, i.itemCode, m.itemName, i.qty,
        (SELECT SUM(b.qtyGr) FROM batch b WHERE b.lineNum = i.lineNum AND b.itemCode = i.itemCode) AS qtyGr,
        m.uom,
        (
          SELECT b.lineNum, b.itemCode, ISNULL(b.qtyGr, 0) AS qty, ISNULL(b.qtyGr, 0) AS qtyGr,
            b.expDateGr, m.uom
          FROM batch b WHERE b.lineNum = i.lineNum AND b.itemCode = i.itemCode
          FOR JSON PATH, INCLUDE_NULL_VALUES
        ) AS batches
      FROM items i
      OUTER APPLY (
        SELECT MAX(t.ItemName) AS itemName, MAX(u.uomTo) AS uom
        FROM WMS.dbo.Mst_Item t
        LEFT JOIN WMS.dbo.View_Mst_ItemUomConversion u ON u.ItemCode = t.ItemCode
        WHERE t.ItemCode = i.itemCode
      ) m
      ORDER BY i.lineNum, i.itemCode
    `, [this.TB_ASN, companyId, orderType, docNum, this.TB_GR, companyId]));

    return rows.map(row => ({ ...row, batches: JSON.parse(row.batches || '[]') }));
  }

  static async detailDnItemProd(
    input: docUploadPayload
  ): Promise<DocumentBatchRowDn[]> {
    const { companyId, orderType, docNum } = input;
    const rows = await this.query<(Omit<DocumentBatchRowDn, 'batches'> & { batches: string })[]>(this.db.raw(`
      WITH batch AS (
        SELECT d.DO_NO, d.ORDER_TYPE, d.COMP_CODE AS compCode, d.LINE_NO AS lineNum,
          d.SKU AS itemCode, SUM(CAST(d.QTY AS decimal(18,2))) AS qty,
          CONVERT(varchar(10), TRY_CONVERT(date, CONCAT('20', LEFT(dn.LOT, 2), '-',
            SUBSTRING(dn.LOT, 3, 2), '-', RIGHT(dn.LOT, 2)), 120), 120) AS expDateDn,
          SUM(CAST(ISNULL(dn.QTY, 0) AS decimal(18,2))) AS qtyDn
        FROM ?? d
        LEFT JOIN ?? dn WITH (NOLOCK) ON d.COMP_CODE = dn.COMP_CODE
          AND d.DO_NO = dn.DO_NO AND d.ORDER_TYPE = dn.ORDER_TYPE AND d.LINE_NO = dn.LineNum
        WHERE d.is_cancel = 0 AND d.COMPANY_ID = ? AND d.ORDER_TYPE = ? AND d.DO_NO = ?
        GROUP BY d.DO_NO, d.ORDER_TYPE, d.COMP_CODE, d.LINE_NO, d.SKU, dn.LOT
      )
      SELECT TOP 10 t1.DO_NO AS docNum, t1.ORDER_TYPE AS trkType, t1.LINE_NO AS lineNum,
        t1.SKU AS itemCode, MAX(t2.ItemName) AS itemName,
        SUM(CAST(t1.QTY AS decimal(18,2))) AS qty,
        SUM(CAST(ISNULL(t4.QTY, 0) AS decimal(18,2))) AS qtyDn,
        MAX(t3.uomTo) AS uom,
        (
          SELECT b.lineNum, b.itemCode, b.qty, b.qtyDn, '-' AS expDate, b.expDateDn, MAX(t3.uomTo) AS uom
          FROM batch b
          WHERE b.DO_NO = t1.DO_NO AND b.ORDER_TYPE = t1.ORDER_TYPE AND b.lineNum = t1.LINE_NO
          GROUP BY b.DO_NO, b.ORDER_TYPE, b.compCode, b.itemCode, b.expDateDn, b.qty, b.qtyDn, b.lineNum
          FOR JSON PATH
        ) AS batches
      FROM ?? t1
      LEFT JOIN WMS.dbo.Mst_Item t2 ON t1.SKU = t2.ItemCode
      LEFT JOIN WMS.dbo.View_Mst_ItemUomConversion t3 ON t1.SKU = t3.ItemCode
      LEFT JOIN ?? t4 WITH (NOLOCK) ON t1.DO_NO = t4.DO_NO AND t1.ORDER_TYPE = t4.ORDER_TYPE AND t1.LINE_NO = t4.LineNum
      WHERE t1.is_cancel = 0 AND t1.COMPANY_ID = ? AND t1.ORDER_TYPE = ? AND t1.DO_NO = ?
      GROUP BY t1.DO_NO, t1.ORDER_TYPE, t1.LINE_NO, t1.SKU
      ORDER BY t1.LINE_NO
    `, [
      this.TB_DO, this.TB_DN, companyId, orderType, docNum,
      this.TB_DO, this.TB_DN, companyId, orderType, docNum,
    ]));

    return rows.map(row => ({ ...row, batches: JSON.parse(row.batches || '[]') }));
  }

  static async detailDnItemRplc(input: docUploadPayload): Promise<DocumentBatchRowDn[]> {
    const { companyId, orderType, docNum } = input;
    const rows = await this.query<(Omit<DocumentBatchRowDn, 'batches'> & { batches: string })[]>(this.db.raw(`
      WITH doLots AS (
        SELECT DO_NO, ORDER_TYPE, COMP_CODE, LINE_NO AS lineNum, SKU, LOT,
          SUM(CAST(QTY AS decimal(18,2))) AS qty
        FROM ??
        WHERE is_cancel = 0 AND COMPANY_ID = ? AND ORDER_TYPE = ? AND DO_NO = ?
        GROUP BY DO_NO, ORDER_TYPE, COMP_CODE, LINE_NO, SKU, LOT
      ),
      dnLots AS (
        SELECT COMP_CODE, LineNum, SKU, LOT, SUM(CAST(ISNULL(QTY, 0) AS decimal(18,2))) AS qtyDn
        FROM ?? WITH (NOLOCK)
        WHERE COMPANY_ID = ? AND ORDER_TYPE = ? AND DO_NO = ?
        GROUP BY COMP_CODE, LineNum, SKU, LOT
      ),
      batch AS (
        SELECT d.lineNum, d.SKU AS itemCode, d.qty, ISNULL(dn.qtyDn, 0) AS qtyDn,
          TRY_CONVERT(date, '20' + LEFT(d.LOT, 4) + RIGHT(d.LOT, 2), 112) AS expDate,
          TRY_CONVERT(date, '20' + LEFT(dn.LOT, 4) + RIGHT(dn.LOT, 2), 112) AS expDateDn
        FROM doLots d
        LEFT JOIN dnLots dn ON dn.COMP_CODE = d.COMP_CODE AND dn.LineNum = d.lineNum
          AND dn.SKU = d.SKU AND dn.LOT = d.LOT

        UNION ALL

        SELECT dn.LineNum, dn.SKU, 0, dn.qtyDn, NULL, TRY_CONVERT(date, '20' + LEFT(dn.LOT, 4) + RIGHT(dn.LOT, 2), 112)
        FROM dnLots dn
        LEFT JOIN doLots d ON d.COMP_CODE = dn.COMP_CODE AND d.lineNum = dn.LineNum
          AND d.SKU = dn.SKU AND d.LOT = dn.LOT
        WHERE d.DO_NO IS NULL
      ),
      items AS (
        SELECT DO_NO AS docNum, ORDER_TYPE AS trkType, lineNum, SKU AS itemCode, SUM(qty) AS qty
        FROM doLots GROUP BY DO_NO, ORDER_TYPE, lineNum, SKU
      )
      SELECT i.docNum, i.trkType, i.lineNum, i.itemCode, MAX(m.ItemName) AS itemName, i.qty,
        (SELECT SUM(b.qtyDn) FROM batch b WHERE b.lineNum = i.lineNum AND b.itemCode = i.itemCode) AS qtyDn,
        MAX(u.uomTo) AS uom,
        (
          SELECT b.lineNum, b.itemCode, b.qty, b.qtyDn, b.expDate, b.expDateDn, MAX(u.uomTo) AS uom
          FROM batch b WHERE b.lineNum = i.lineNum AND b.itemCode = i.itemCode
          FOR JSON PATH, INCLUDE_NULL_VALUES
        ) AS batches
      FROM items i
      LEFT JOIN WMS.dbo.Mst_Item m ON m.ItemCode = i.itemCode
      LEFT JOIN WMS.dbo.View_Mst_ItemUomConversion u ON u.ItemCode = i.itemCode
      GROUP BY i.docNum, i.trkType, i.lineNum, i.itemCode, i.qty
      ORDER BY i.lineNum
    `, [
      this.TB_DO, companyId, orderType, docNum,
      this.TB_DN, companyId, orderType, docNum,
    ]));

    return rows.map(row => ({ ...row, batches: JSON.parse(row.batches || '[]') }));
  }
  
  

   
}

export default CombineModel;
