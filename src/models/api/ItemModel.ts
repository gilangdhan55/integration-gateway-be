import logger from '../../config/logger.js';
import { typedbName } from '../../types/base.js';
import { IItemSap, ISkuCreated } from '../../types/item.js';
import BaseModel from './baseModel.js';  
  
class ItemModel extends BaseModel {

  static async getProductSap(
    sku: string[], 
    company: typedbName
  ) : Promise<IItemSap[]> { 
    try {
      const db  = this.db; 
      const sap = db.queryBuilder();

      const rows = await sap
      .select('*')
      .from(
        db.raw(`
          (
            SELECT
              a.Customer_PLU_code,
              a.Long_Description,
              a.ORDER_UNIT,
              a.[C/F],
              a.stock_unit,
              a.Pack_Size,
              a.Ruang,
              a.Category,
              a.Storage_Live,
              a.BARCODE_ID, 
              ISNULL(a.[Length],0) AS Length,
              ISNULL(a.[Width],0) AS Width,
              ISNULL(a.[Height],0) AS Height,
              ISNULL(a.[Weight],0) AS Weight,
              a.[Status],
              a.[Customer],
              a.Movement_Type,
              a.Currency,
              a.Tracking,
              a.Critical_Days,
              a.[Location],
              a.Volume_Unit,
              a.Weight_UOM,
              a.Storage_Temp_From,
              a.Storage_Temp_To,
              a.Shelf_Life,
              a.Critical_Days1,
              a.Volume_UOM,
              CASE
                WHEN b.Customer_PLU_code IS NULL THEN 0
                WHEN
                  a.ORDER_UNIT COLLATE SQL_Latin1_General_CP1_CI_AS != b.ORDER_UNIT OR
                  a.stock_unit COLLATE SQL_Latin1_General_CP1_CI_AS != b.stock_unit OR
                  a.[C/F] != b.[C/F] OR
                  a.Ruang != b.Ruang OR
                  LTRIM(RTRIM(a.Long_Description)) COLLATE SQL_Latin1_General_CP1_CI_AS != LTRIM(RTRIM(b.Long_Description)) OR
                  a.BARCODE_ID COLLATE SQL_Latin1_General_CP1_CI_AS != b.BARCODE_ID OR
                  ISNULL(ROUND(a.[Width],4),0) != ISNULL(ROUND(TRY_CONVERT(NUMERIC(18,4), b.[Width]),4),0) OR
                  ISNULL(ROUND(a.[Height],4),0) != ISNULL(ROUND(TRY_CONVERT(NUMERIC(18,4), b.[Height]),4),0) OR
                  ISNULL(ROUND(a.[Weight],4),0) != ISNULL(ROUND(TRY_CONVERT(NUMERIC(18,4), b.[Weight]),4),0) OR 
                  a.[Status] COLLATE SQL_Latin1_General_CP1_CI_AS != b.[Status]
                THEN 1
                ELSE 2
              END AS is_update
            FROM (
              SELECT
                O.ItemCode AS Customer_PLU_code,
                O.ItemName AS Long_Description,
                CASE 
                  WHEN SALUNITMSR = 'PIECES' THEN 'PC'
                  WHEN SALUNITMSR = 'CARTON' THEN 'CAR'
                  WHEN SALUNITMSR = 'GRAM'   THEN 'GR'
                  ELSE SALUNITMSR 
                END AS ORDER_UNIT,
                CAST(NUMINBUY AS INT) AS [C/F],
                CASE 
                  WHEN SALUNITMSR = 'PIECES' THEN 'PC'
                  WHEN SALUNITMSR = 'CARTON' THEN 'CAR'
                  WHEN SALUNITMSR = 'GRAM' THEN 'GR'
                  ELSE SALUNITMSR 
                END AS stock_unit,
                1 AS Pack_Size,
                CASE 
                  WHEN u_idu_typeitem IN ('CHILL','CHIL','FRESH') THEN 'CHILLER' 
                  WHEN u_idu_typeitem IN ('AC TEMP','CHOCOLATE') THEN 'AC ROOM'
                  WHEN u_idu_typeitem = 'DRY' THEN 'NORMAL'
                  WHEN u_idu_typeitem = 'FROZEN' THEN 'FROZEN'
                END AS Ruang,
                '' AS Category,
                '' AS Storage_Live,
                O.frgnname AS BARCODE_ID,
                ISNULL(O.blength1,0) AS [Length],
                ISNULL(O.bwidth1,0)  AS [Width],
                ISNULL(O.bheight1,0) AS [Height],
                ISNULL(O.bweight1,0) AS [Weight],
                CASE WHEN O.frozenFor = 'N' THEN 'Active' ELSE 'NonActive' END AS [Status],
                'PK' AS [Customer],
                'NORMAL' AS Movement_Type,
                'IDR' AS Currency,
                '' AS Tracking,
                '' AS Critical_Days,
                '' AS [Location],
                '' AS Volume_Unit,
                'gram' AS Weight_UOM,
                '4' AS Storage_Temp_From,
                '2' AS Storage_Temp_To,
                '' AS Shelf_Life,
                '' AS Critical_Days1,
                '' AS Volume_UOM
              FROM [PKSRV-SAP].${company}.dbo.OITM O (nolock)
              WHERE O.frgnname IS NOT NULL AND O.SALUNITMSR IS NOT NULL
            ) a
            LEFT JOIN ms_product_cs b (nolock) ON a.Customer_PLU_code COLLATE SQL_Latin1_General_CP1_CI_AS = b.Customer_PLU_code
            ) products
          `)
      )
      .whereRaw('LEN(BARCODE_ID) > 5') 
      .modify((qb) => {
          if(sku.length > 0) {
              qb.whereIn('Customer_PLU_code', sku);
          }
      });
        
      return await rows; 
    } catch (error: unknown) {
      logger.error(`Error in getProductSap : ${String(error)}`);
      throw error;
    }
  }
  
  static async getExistsSku(
    sku: string[],  
  ) : Promise<ISkuCreated[] > { 
    const db  = this.db; 
      
    const cteSku = sku.map((_row: string) => `(?)`).join(', '); 
    const bindings = [...sku];
    
    const builder = db.raw(`
      WITH cekSku(sku) AS (
        SELECT *
        FROM (VALUES ${cteSku}) v(sku)
      )
      SELECT 
        distinct
        c.sku,
        CASE 
          WHEN r.Customer_Plu_Code IS NULL THEN 0 
          ELSE 1
        END AS isExists
      FROM cekSku c
      LEFT JOIN ms_product_cs r (nolock) ON c.sku = r.Customer_Plu_Code
    `, bindings);

    return this.query(builder);
  }

}



export default ItemModel;