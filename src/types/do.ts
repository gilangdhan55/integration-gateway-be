import type { typedbName, typeCompany, operatorExec, statusDoc, trkTypeOutbond, typeCompCode, trkTypeDocType } from "./base.js";

export type DoType = 'ITEM' | 'BUND' | 'SMPL' | 'LSTG' | 'RPLC' | 'PROD';

export interface DoDocument {
  trkType: trkTypeOutbond;
  docNum: number | string;
  noReff: string | null;
  docDate: string | null;
  delDate: string | null;
  vendor: string | null;
  vendorName: string | null;
  shippment: string | null;
  compStatus: DoCompanyStatus[];
  created_at: string | null;
  sjNo: number | string | null;
}

export interface DoCompanyStatus {
  compCode?: typeCompCode;
  plNumber: string;
  uploadStatus: statusDoc | 'History Error';
  dnStatus: 'Posted Sap' | 'Partial / DN Not match' | 'DN Arrived' | 'Waiting DN';
}

export type DoDocumentRow = Omit<DoDocument, 'compStatus'> & {
  series: string;
  compStatus: string | null;
};

export interface DoDetailBatch {
  DO_NO: DoDocument['docNum'];
  ORDER_TYPE: DoDocument['trkType'];
  compCode: string;
  lineNum: number;
  itemCode: string;
  expDate: string | null;
  expDateDn: string | null;
  qty: number | null;
  qtyDn: number;
}

export interface DoDetailItem {
  compCode: string;
  lineNum: number;
  itemCode: string;
  itemName: string;
  qty: number;
  qtyDn: number;
  batches: DoDetailBatch[];
}

export interface DoDocumentDetail extends DoDocument {
  items: DoDetailItem[];
}

export interface ILoadDoDocuments {
  data: (DoDocument & { series: string })[];
  page: number;
  limit: number;
  totalRecord: number;
  totalPage: number;
}

export interface IDoValidationDoc {
  DO_NO: number;
  ORDER_TYPE: DoType;
  LINE_NO: number;
  SERIES: string;
  OUTLETID: string;
  SKU: string;
  SITE: string;
}

export interface IDoColdspace { 
  SERIES: string;
  COMP_CODE: string;
  DO_NO: number | string;
  STO_NO: string;
  ORDER_TYPE: DoType;
  DO_DATE: string;
  DEL_DATE: string;
  SUP_SITE: string;
  SITE: string
  LINE_NO: number;
  SKU: string;
  QTY: number;
  LOT: string;
  PRICE: number | string;
  ADDRESS: string;
  ADDRESS2: string;
  URGENT: string;
  ETA: string;
  GENCOMM: string;
  CUST_INST: string;
  OUTLETID: string;
  PO_EXPIRY_DATE: string;
  MED_TYPE: number;
  MED_REASON: string;
  CONSIGNEE_DESC: string;  
  WhsCode: string;
  Type?: 's' | 'd';
  BATCHNUM?: string;
  status?: number;
  CARRIER_NAME?: string;
  SERVICE_TYPE?: string;
  is_new_outlet?: number;
  is_new_sku?: number;
  is_success?: number | null;
}

export interface ILocalDo {
  DO_NO: number;
  ORDER_TYPE: trkTypeOutbond;
  LINE_NO: number;
  SKU: string;
  COMPANY_ID: typeCompany;
  QTY: number;
  ismatch: null | number;
  jo_status: null | number;
  is_success: null | number;
  name_file: string;
  SERIES: string;
}

export interface ILocalLastUploadDo {
  DO_NO: number;
  ORDER_TYPE: trkTypeOutbond; 
  COMPANY_ID: typeCompany; 
  created_by: string; 
}

export type GroupedDo = Record<string, Record<string, IDoColdspace[]>>;

export interface GroupDoByOrderTypeResult {
  dataPre: GroupedDo;
  dataOri: GroupedDo;
}
 
export interface IDOlocalKeyDelete {
  DO_NO: number; 
  ORDER_TYPE: DoType;
  COMP_CODE: number;
  COMPANY_ID: typeCompany;
} 

export interface IDoUpload extends IDoColdspace {
  is_upload?: number;
  name_file?: string;
  status?: number;
  path_file?: string;
  created_by?: string; 
  COMPANY_ID:typeCompany;
}

export interface IAffectedInsertDoLocal {
  id: number;
  DO_NO: number;
  ORDER_TYPE: trkTypeOutbond;
  DO_DATE: string;
  SITE: string;
  SKU: string; 
  COMPANY_ID: typeCompany;
}


export type doValidationDoc = ( 
  company: typedbName, 
  operator:  operatorExec, 
  docNum : string,  
  docNumTo: string | null,
  compCode: string | null
) => Promise<IDoValidationDoc[] | undefined>;

export interface IProgresCheckDo {
  compCode: string;
  COMP_CODE: number;
  DO_NO: number | string;
  name_file: string;
  created_at: string;
  is_success: null | number;
  ORDER_TYPE: trkTypeOutbond;
  is_cancel: 0 | 1;
  created_at_time: string;
  is_new_sku: 0 | 1
  is_new_outlet: 0 | 1;
  OUTLETID: string;
  SERIES: string;
  type: string;
  total_upload: number;
  companyId: typeCompany;
}

export interface IUpdateDoPayload {
  docNum: string;
  trkType: DoType;
  series: string;
  companyId: typeCompany;
  fileName: string;
  isSuccess: number;
  uploadAt: string;
  compCode: string;
  userId: string | number;
}

export interface ICheckUpdMasterDo {
  companyId: typeCompany;
  trkType: trkTypeDocType;
  series: string;
  docNum: string; 
  orderType: trkTypeDocType;
  compCode: typeCompCode;
}

export interface ICheckUpdMasterDoResult extends ICheckUpdMasterDo{ 
  isOutletCreated: boolean;
  isSkuCreated: boolean;
}

