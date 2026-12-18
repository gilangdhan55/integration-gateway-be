import { companyDbType, companyIdType, operatorExec } from "./base.js";

export type asnTypesDoc = 'RPLC' | 'N-TY' | 'PROD';

export interface AsnCompStatus {
  compCode: string | number | null;
  wmsAsnNumber: string | number | null;
  uploadStatus: 'Waiting' | 'Failed' | 'Success';
  grStatus: 'Posted Sap' | 'Posted Partial' | 'GR Received' | 'GR Partial' | 'Waiting GR';
  grNumber: string | number | null;
}

export interface AsnDocument {
  docNum: string | number;
  trkType: asnTypesDoc;
  docDate: Date | null;
  delDate: Date | null;
  vendor: string | null;
  vendorName: string | null;
  noReff: string | null;
  comments: string | null;
  seriesName: string | null;
  compStatus: AsnCompStatus[];
  uploadAt: Date | null;
}

export interface AsnDetailBatch {
  lineNum?: number;
  itemCode?: string;
  itemName?: string;
  qty?: number;
  qtyGr?: number;
  expDate?: string;
}

export interface AsnDetailItem {
  docNum: string | number;
  compCode: string | number | null;
  lineNum: number;
  itemName: string | null;
  qty: number;
  qtyGr: number | null;
  uom: string | null;
  batch: AsnDetailBatch[];
}

export interface AsnDocumentDetail extends AsnDocument {
  items: AsnDetailItem[];
}

export interface ILoadAsnDocuments {
  data: AsnDocument[];
  page: number;
  limit: number;
  totalRecord: number;
  totalPage: number;
}

export interface IAsnValidationDoc {
  ASN_DOC_NO: number;
  ASN_TYPE: asnTypesDoc;
  LINE_NO: number;
  SERIES: string;
}
 
export type asnValidationDoc = ( 
  company: companyDbType, 
  operator:  operatorExec, 
  docNum : string,  
  docNumTo: string | null
) => Promise<IAsnValidationDoc[] | undefined>;

export interface ILocalAsn{
  ASN_DOC_NO: number;
  ASN_TYPE: asnTypesDoc;
  LINE_NO: number;
  SKU: string;
  COMPANY_ID: string;
  QTY: number;
  name_file: string | null;
  SERIES: string;
  is_success: number; 
  jo_status: number | null;
  ismatch: number | null; 
}

export interface IAsnColdspace {
  SERIES: string;
  ASN_DOC_NO: number | string;
  COMP_CODE: number; 
  ASN_TYPE: asnTypesDoc;
  ASN_DATE: string;
  ETA: string;
  SITE: string;
  SUP_SITE: string;
  LINE_NO: number;
  SKU: string;
  DESC: string;
  QTY: number;
  UOM: string;
  LOT: string;
  GENCOMM: string;
  CONSIGNEE_DESC: string;
  Reff_now: string | number;
}

export interface IAsnUpload extends IAsnColdspace {
  is_upload?: number;
  name_file?: string;
  status?: number;
  path_file?: string;
  created_by?: string; 
  COMPANY_ID:companyIdType;
}

export type GroupedAsn = Record<string, Record<string, IAsnColdspace[]>>;

export interface GroupAsnByOrderTypeResult {
  dataPre: GroupedAsn;
  dataOri: GroupedAsn;
}
 
export interface IAsnlocalKeyDelete {
  ASN_DOC_NO: number; 
  ASN_TYPE: asnTypesDoc;
  COMP_CODE: number;
  COMPANY_ID: companyIdType;
} 

export interface IAffectedInsertAsnLocal {
  id: number;
  ASN_DOC_NO: number;
  ASN_TYPE: asnTypesDoc;
  ASN_DATE: string;
  SITE: string;
  SKU: string; 
  COMPANY_ID: companyIdType;
}
