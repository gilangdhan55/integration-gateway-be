import { companyIdType, docTypes, ISummaryCountRes } from "../types/base.js";
import masterModel from "../models/api/master.js";
import DoModel from "../models/api/doModel.js";
import PoModel from "../models/api/poModel.js";
import StoModel from "../models/api/stoModel.js";
import AsnModel from "../models/api/asnModel.js";

class MasterService { 
  // private readonly typeDocAllowed : string[] = ['do','sto','asn','po']; 
  async documentLoadType(docType: docTypes) {
    return masterModel.documentLoadType(docType);
  }

  async documentSummary(companyId: companyIdType) : Promise<ISummaryCountRes> { 
    const [doSummary, poSummary, stoSummary, asnSummary] = await Promise.all([
      DoModel.countSummaryDo(companyId),
      PoModel.countSummaryPo(companyId),
      StoModel.countSummarySto(companyId),
      AsnModel.countSummaryAsn(companyId),
    ]);

    return {
      DO: doSummary,
      PO: poSummary,
      STO: stoSummary,
      ASN: asnSummary
    } 
  }
  
}


export default new MasterService();