import logger from '../../config/logger.js';
import { typedbName } from '../../types/base.js';
import { IOutletLocal, IOutletSap } from '../../types/outlet.js';
import BaseModel from './baseModel.js';  
  
class OutletModel extends BaseModel {

  static async getOutletSap(
    company: typedbName, 
    SITE?: string | string[] | null, 
    OUTLETID?: string | string[] | null
  ) : Promise<IOutletSap[]> {
    try {
      const db  = this.db;
      const sap = db.queryBuilder(); 
      
      const rows = await sap
      .select('*')
      .from(db.raw(`(
        SELECT DISTINCT 
          sap.Company_Code, sap.Carrier_Code, sap.Subgroup, sap.Ship_Point_ID, sap.Ship_Point_Description, sap.ADDRESS, sap.ADDRESS2, sap.ADDRESS3, sap.Postal_Code, sap.Phone_Number, sap.fax, sap.Contact_Person, sap.Method_pick, sap.Min_Exp_day, sap.Type_tax, sap.long, sap.Lat, sap.Dist, UPPER(sap.Outlet_ID) AS Outlet_ID,  sap.linenum,
          CASE
            WHEN cs.Ship_Point_ID IS NULL THEN 0
            WHEN
              sap.Ship_Point_Description COLLATE SQL_Latin1_General_CP1_CI_AS != cs.Ship_Point_Description OR 
              sap.[ADDRESS] COLLATE SQL_Latin1_General_CP1_CI_AS != cs.[ADDRESS] OR
              sap.[ADDRESS2] COLLATE SQL_Latin1_General_CP1_CI_AS != cs.[ADDRESS2] OR
              sap.Postal_Code COLLATE SQL_Latin1_General_CP1_CI_AS != cs.Postal_Code OR
              sap.Postal_Code COLLATE SQL_Latin1_General_CP1_CI_AS != cs.Postal_Code OR
              sap.Long COLLATE SQL_Latin1_General_CP1_CI_AS != cs.Long OR
              lower(sap.Outlet_ID) COLLATE SQL_Latin1_General_CP1_CI_AS != lower(cs.Outlet_ID) 
            THEN 1
            ELSE 2
          END AS is_update 
        FROM (
          SELECT
            '1100' AS Company_Code,
            '1100' AS Carrier_Code,
            'SAP'  AS Subgroup,  
            BP.CARDCODE AS Ship_Point_ID,
            LEFT(BP.CARDNAME,66) AS Ship_Point_Description, 
            LEFT(REPLACE(AD.Street, '"', ''),50) AS [ADDRESS],
            REPLACE(LEFT(ISNULL(AD.City,''),50),   '"', '') AS [ADDRESS2],
            '' AS [ADDRESS3], 
            ISNULL(LEFT(AD.ZIPCODE,10), '0000')   AS Postal_Code,
            '' AS Phone_Number,
            '' AS fax,
            '' AS Contact_Person, 
            'FEFO' AS Method_pick,
            1 AS [Min_Exp_day],
            '' AS Type_tax, 
            ISNULL(LEFT(AD.U_IDU_LONGITUDE,40), '0.0.0.0') AS Long,
            ISNULL(LEFT(AD.U_IDU_LATITUDE,40),  '0.0.0.0') AS Lat, 
            '' AS Dist,
            LEFT(AD.address,50) AS Outlet_ID,
            AD.Linenum
          FROM [PKSRV-SAP].${company}.[dbo].OCRD BP WITH (NOLOCK)
          INNER JOIN [PKSRV-SAP].${company}.[dbo].OCRG OG WITH (NOLOCK) ON BP.GroupCode = OG.GroupCode AND BP.CardType = 'C' 
          INNER JOIN [PKSRV-SAP].${company}.[dbo].CRD1 AD WITH (NOLOCK) ON BP.CardCode = AD.CardCode AND AD.AdresType = 'S' 
          WHERE BP.CardType = 'C' and AD.Street is not null) sap
          LEFT JOIN ms_customer_cs cs on sap.Ship_Point_ID collate database_default = cs.Ship_Point_ID 
          and sap.linenum = cs.linenum  
        ) csap     
        `)
      )
      .whereIn('is_update', [0, 1])
      .modify((qb) => {
          if(SITE) {
              if(Array.isArray(SITE)) {
                  qb.andWhereRaw(`Ship_Point_ID in ('${SITE.join("','")}')`); 
              }else{
                  qb.andWhereRaw(`Ship_Point_ID in ('${SITE}')`);
              }
          }
          if(OUTLETID) { 
            const outletArray = Array.isArray(OUTLETID) ? OUTLETID : [OUTLETID];
            const outletLower = outletArray.map(x => x.toLowerCase());
            qb.whereRaw(  `lower(Outlet_ID) in (${outletLower.map(() => '?').join(',')})`,outletLower);
          }
      });
      
      const result : IOutletSap[] = await this.query(rows);
      
      return result as IOutletSap[];
    } catch (error: unknown) {
      logger.error(`Error in getLocalPoData : ${String(error)}`);
      throw error;
    }
  }

  static async getOutletLocal(
    site: string[],  
  ) : Promise<IOutletLocal[]> {  
    const db        = this.db;  
    const bindings  = [...site];
    
    const builder = db('ms_customer_cs')
    .distinct()
    .select([
      'Ship_Point_ID as [site]',
      'Outlet_ID as outletId'
    ])
    .whereIn('Ship_Point_ID', bindings);

    return this.query(builder); 
  }
}



export default OutletModel;