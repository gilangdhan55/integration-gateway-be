import { companyIdType, docTypes, ISummaryCount, ISummaryVolume } from "../types/base.js";
import masterModel from "../models/api/master.js"; 
import baseModel from "../models/api/baseModel.js";

class MasterService { 
  // private readonly typeDocAllowed : string[] = ['do','sto','asn','po']; 
  async documentLoadType(docType: docTypes) {
    return masterModel.documentLoadType(docType);
  }

  async documentSummary(companyId: companyIdType) : Promise<ISummaryCount[]> { 
    return await baseModel.countSummaryDoc(companyId); 
  }

  async volumeSummary(companyId: companyIdType) : Promise<ISummaryVolume[]> {  
    return await baseModel.volumeSummary(companyId); 
  }
  
}


export default new MasterService();