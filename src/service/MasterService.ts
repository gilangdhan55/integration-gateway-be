import { docTypes } from "../types/base.js";
import masterModel from "../models/api/master.js";

class MasterService { 
  // private readonly typeDocAllowed : string[] = ['do','sto','asn','po'];

  async documentLoadType(docType: docTypes) {
    return masterModel.documentLoadType(docType);
  }
  
}


export default new MasterService();