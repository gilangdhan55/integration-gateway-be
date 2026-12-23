import { typeCompany, docTypes, IDocumentStatus, ISummaryCount, ISummaryVolume, IDocumentLatest, typedbName } from "../types/base.js";
import masterModel from "../models/api/master.js"; 
import baseModel from "../models/api/baseModel.js";
import { cachedDocuments } from "../utils/documentCache.js";

class MasterService { 
  // private readonly typeDocAllowed : string[] = ['do','sto','asn','po']; 
  async documentLoadType(docType: docTypes) {
    return cachedDocuments(`type:${docType}`, () => masterModel.documentLoadType(docType));
  }

  async documentSummary(companyId: typeCompany) : Promise<ISummaryCount[]> { 
    return await baseModel.countSummaryDoc(companyId); 
  }

  async volumeSummary(companyId: typeCompany) : Promise<ISummaryVolume[]> {  
    return await baseModel.volumeSummary(companyId); 
  }
  
  async documentStatus(companyId: typeCompany) : Promise<IDocumentStatus[]> {  
    return cachedDocuments(`status:${companyId}`, async () => [
      await baseModel.documentDoStatus(companyId),
      await baseModel.documentPoStatus(companyId),
      await baseModel.documentStoStatus(companyId),
      await baseModel.documentAsnStatus(companyId),
    ]);
  }

  async documentLatest(companyId: typeCompany) : Promise<IDocumentLatest[]> {  
    return cachedDocuments(`latest:${companyId}`, () => baseModel.documentLates(companyId));
  }

  async vendor(dbName: typedbName) {
    return cachedDocuments(`latest:${dbName}`, () => masterModel.vendorSap(dbName));
  }
  
}


export default new MasterService();
