import type { docUploadPayload } from "./base.js";
import {   IAsnValidationDoc } from "./asn.js";
import { typedbName, operatorExec } from "./base.js";
import { IDoValidationDoc } from "./do.js";

type CombineStatus        = 'Posted Sap' | 'DN Arrived' | 'Waiting DN';
type CombineUploadStatus  = 'Failed' | 'Success' | 'Waiting';
type CombineTrkType       = 'PROD' | 'RPLC';
type CombineTrkDesc       = 'Produksi' | 'Tukar Guling';

export interface CombineCompStatus {
  compCode: string | number | null;
  wmsAsnNO: string | number | null;
  plNumber: string | number | null;
  uploadStatusDo: CombineUploadStatus;
  uploadStatusAsn: CombineUploadStatus;
  dnStatus: CombineStatus;
  grStatus: CombineStatus;
  docNum: string | number;
  issueNo: string | number | null;
  receiptNo: string | number | null;
}

export interface CombineDocument {
  docNum: string | number;
  trkType: CombineTrkType;
  trkDesc: CombineTrkDesc;
  docDate: Date | null;
  delDate: Date | null;
  remarks: string | null;
  series: string | number | null;
  uploadAt: Date | null;
  compStatus: CombineCompStatus[];
}

export interface ILoadCombineDocuments {
  data: CombineDocument[];
  page: number;
  limit: number;
  totalRecord: number;
  totalPage: number;
}

export type combineValidationDocAsn = ( 
  company: typedbName, 
  operator:  operatorExec, 
  docNum : string,  
  docNumTo: string | null,
  type: 's' | 'd' | undefined
) => Promise<IAsnValidationDoc[] | undefined>;

export type combineValidationDocDo = ( 
  company: typedbName, 
  operator:  operatorExec, 
  docNum : string,  
  docNumTo: string | null,
  type?: string | undefined,
  compCode?: string | null | undefined
) => Promise<IDoValidationDoc[] | undefined>;
 
export interface BatchItemDn {    
  lineNum: number;
  itemCode: string;
  qty: number;
  qtyDn: number; 
  expDate: string | null;
  expDateDn: string | null; 
  uom?: string | null;
}
 
export interface DocumentBatchRowDn {
  docNum: number;
  trkType: CombineTrkType;        
  lineNum: number;
  itemCode: string;
  itemName: string | null;
  qty: number;
  qtyDn: number;
  uom: string | null;
  batches: BatchItemDn[];  
}


export type combineDetailItemDn = (input: docUploadPayload) => Promise<DocumentBatchRowDn[] | undefined>;

export interface BatchItemGr {
  lineNum: number;
  itemCode: string;
  qty: number;
  qtyGr: number;
  expDateGr: string | null;
  uom: string | null;
}

export interface DocumentBatchRowGr {
  docNum: number;
  trkType: CombineTrkType;
  lineNum: number;
  itemCode: string;
  itemName: string | null;
  qty: number;
  qtyGr: number | null;
  uom: string | null;
  batches: BatchItemGr[];
}


export interface IDetailCombine extends CombineDocument {
  gr: DocumentBatchRowGr[];
  dn: DocumentBatchRowDn[];
}