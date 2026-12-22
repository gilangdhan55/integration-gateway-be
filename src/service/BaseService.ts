import {env}  from "../config/env.js";
import { toArray } from "../helper/app-helper.js";
import baseModel from "../models/api/baseModel.js";
import { ICompany, ICompanyClient } from "../types/base.js";

class BaseService {  
  protected LOCAL_INBOX_PO  = env.LOCAL_INBOX_PO;
  protected LOCAL_INBOX_DO  = env.LOCAL_INBOX_DO;
  protected LOCAL_INBOX_STO = env.LOCAL_INBOX_STO;
  protected LOCAL_INBOX_ASN = env.LOCAL_INBOX_ASN;

  protected FTP_INBOX_PO    = env.FTP_INBOX_PO;
  protected FTP_INBOX_DO    = env.FTP_INBOX_DO;
  protected FTP_INBOX_STO   = env.FTP_INBOX_STO;
  protected FTP_INBOX_ASN   = env.FTP_INBOX_ASN;

  protected NODE_ENV        = env.NODE_ENV;

  protected allowedSave:Array<string>  = ['tsap3_id', 'wms_id'];

  async companyList() : Promise<ICompanyClient[]> {
    const result = await baseModel.getCompany();
    
    const companys = Array.isArray(result) ? result.map((item: ICompany) => ({ 
      companyId: item.companyId,
      name: item.name,
    })) : toArray(result).map(({ companyId, name }: ICompany) => ({ companyId, name }));
    
    return companys as ICompanyClient[];
  }

}
 
export default BaseService;
export const baseService = new BaseService();
