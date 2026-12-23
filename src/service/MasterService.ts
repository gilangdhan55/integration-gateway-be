import { typeCompany, docTypes, IDocumentStatus, ISummaryCount, ISummaryVolume, IDocumentLatest } from "../types/base.js";
import masterModel from "../models/api/master.js"; 
import baseModel from "../models/api/baseModel.js";

class MasterService { 
  // private readonly typeDocAllowed : string[] = ['do','sto','asn','po']; 
  async documentLoadType(docType: docTypes) {
    return masterModel.documentLoadType(docType);
  }

  async documentSummary(companyId: typeCompany) : Promise<ISummaryCount[]> { 
    return await baseModel.countSummaryDoc(companyId); 
  }

  async volumeSummary(companyId: typeCompany) : Promise<ISummaryVolume[]> {  
    return await baseModel.volumeSummary(companyId); 
  }
  
  async documentStatus(companyId: typeCompany) : Promise<IDocumentStatus[]> {  
    const result = await Promise.all([ 
      await baseModel.documentDoStatus(companyId),
      await baseModel.documentPoStatus(companyId),
      await baseModel.documentStoStatus(companyId),
      baseModel.documentAsnStatus(companyId),
    ]);
    
    return result;
  }

  async documentLatest(companyId: typeCompany) : Promise<IDocumentLatest[]> {  
    return await baseModel.documentLates(companyId); 
  }
  
}


export default new MasterService();