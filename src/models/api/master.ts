import BaseModel from './baseModel.js'; 
import logger from '../../config/logger.js';
import { docTypes, documentsTypesOrder, IVendor, typedbName } from '../../types/base.js';
  

class MasterModel extends BaseModel {
 
  static async documentLoadType(
    docType: docTypes
  ) : Promise<documentsTypesOrder[]|undefined> {
    try {
      // you query table auth
      const builder = this.db
        .fromRaw("document_types_order")
        .select([ 
          "code",
          "order_type as orderType",
          "name",
          "isdefault"
        ])
        .where("code", docType)
        .orderBy("name");

      const result = await this.query(builder);
      return result as documentsTypesOrder[];
    } catch (error: unknown) {
      logger.error(`Error in findByUsername: ${String(error)}`);
      throw error;
    }
  }

  static async vendorSap(dbName: typedbName) : Promise<IVendor[]|undefined> {
    try {
      const db = this.db;
      const builder = db(db.raw(`[PKSRV-SAP].??.dbo.OCRD WITH (NOLOCK)`, [dbName]))
      .distinct()
      .select([
        'CardCode as vendorCode',
        'CardName as vendorName'
      ])
      .where('CardType', 's')
      .orderBy('vendorName','asc');

      const result = this.query(builder);

      return result;
    } catch (error: unknown) {
      logger.error(`Error in findByUsername: ${String(error)}`);
      throw error;
    }
  }

   
}

export default MasterModel;