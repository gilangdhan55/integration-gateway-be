import { companyDbType, companyIdType, NeedDnGrStatus, operatorExec } from "./base.js";

export interface StoDocument {
  status: 'Waiting' | 'Failed' | 'Success';
  docNum: number | string;
  docDate: string;
  docDelDate: string | null;
  compCodeFrom: string | null;
  compCodeSupp: string;
  compDescFrom: string | null;
  compCodeTo: string | null;
  compCodeRcv: string;
  compDescTo: string | null;
  remarks: string | null;
  series: string | null;
  need_dn_gr: NeedDnGrStatus;
  uploadAt: Date | null;
  statusDn: 'Posted Sap' | 'DN Arrived' | 'Not Match Dn' | 'Waiting DN';
  statusGr: 'Posted Sap' | 'GR Arrived' | 'Not Match GR' | 'Waiting GR';
}

export interface HeaderStoDocument extends StoDocument {
  note_error: {
    dn: string | null;
    gr: string | null;
  };
}

export interface StoDetailBatch {
  lot: string | null;
  qty: number | null;
  qtyDn: number | null;
  qtyGr: number | null;
  noteDn: string | null;
  noteGr: string | null;
}

export interface StoDetailItem {
  docNum: StoDocument['docNum'];
  series: StoDocument['series'];
  need_dn_gr: NeedDnGrStatus;
  lineNum: number;
  itemCode: string;
  itemName: string | null;
  uom: string | null;
  qty: number | null;
  qtyDn: number | null;
  qtyGr: number;
  batches: StoDetailBatch[];
  errorBatch: StoDetailBatch[];
}

export interface StoDocumentDetail extends HeaderStoDocument {
  items: StoDetailItem[];
}

export interface ILoadStoDocuments {
  data: StoDocument[];
  page: number;
  limit: number;
  totalRecord: number;
  totalPage: number;
}

export interface IStoValidationDoc {
  STO_NO: number;
  STO_TYPE: 'NORMAL' | 'N-TY';
  LINE_NO: number;
  SERIES: string;
}

export type stoValidationDoc = ( 
  company: companyDbType, 
  operator:  operatorExec, 
  docNum : string,  
  docNumTo: string | null
) => Promise<IStoValidationDoc[] | undefined>;
 
export interface ILocalSto {
  STO_NO: number;
  STO_TYPE: string;
  LINE_NO: number;
  SKU: string;
  COMPANY_ID: string;
  QTY: number;
  name_file: string | null;
  SERIES: string;
  is_success: number;
  need_dn_gr: NeedDnGrStatus;
  jo_status_dn: number | null;
  ismatch_dn: number | null;
  jo_status_gr: number | null;
  ismatch_gr: number | null;
}

export interface IStoColdspace { 
  SERIES: string;
  KEYSTO: string | number;
  STO_TYPE: 'NORMAL' | 'N-TY';
  COMP_CODE: number | string;
  STO_NO: number | string;
  STO_DATE: string;
  DEL_DATE: string;
  COMP_CODE_SUPP: string; 
  COMP_CODE_SUPP_DESC: string; 
  COMP_CODE_RCV: string; 
  COMP_CODE_RCV_DESC: string;
  LINE_NO: number;
  SKU: string;
  SKU_DESC: string;
  QTY: number;
  UOM: string;
  SKU_QUALITY: string;
  LOT:string;
  GENCOMM: string; 
  FromWhsCod: string;
  WhsCode: string;
  BATCHNUM: string;
  cylce_send?: number;
}

export interface IStoUpload extends IStoColdspace {  
  created_by: string;
  name_file: string;
  path_file: string; 
}

export type IStolocalKeyDelete = {
  STO_NO: number; 
  STO_TYPE: 'NORMAL' | 'N-TY';
  COMP_CODE: number;
  COMPANY_ID: companyIdType;
} 

export interface IAffectedInsertStoLocal {
  id: number;
  STO_NO: number;
  STO_TYPE: 'NORMAL' | 'N-TY';
  STO_DATE: string;
  SERIES: string;
  SKU: string; 
  COMPANY_ID: companyIdType;
}

export type GroupedSto = Record<string, Record<string, IStoColdspace[]>>;

export interface GroupStoByOrderTypeResult {
  dataPre: GroupedSto;
  dataOri: GroupedSto;
}