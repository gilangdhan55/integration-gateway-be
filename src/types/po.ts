import { typeCompany, trkTypInbound } from "./base.js";
 
 
export interface PoDocument {
  series: string;
  docNum: string;
  trkType: string;
  docDate: Date;
  delDate: Date;
  vendor: string;
  vendorName: string;
  noReff: string | null;
  created_at: Date;
  compStatus: {
    compCode: string;
    wmsAsnNo?: string;
    uploadStatus: 'Waiting Upload Sku' | 'Failed' | 'History Error' | 'Success' | 'Waiting';
    grStatus: 'Posted Sap' | 'Posted Partial' | 'GR Partial' | 'GR Arrived' | 'Waiting GR';
  }[];
  grNo: number[];
  canSubmit: 0 | 1;
}

export interface ILoadPoDocuments {
  data: PoDocument[];
  page: number;
  limit: number;
  totalRecord: number;
  totalPage: number;
}

export interface HeaderPoDocument extends PoDocument {
  totalSku: number;
}

export interface IPoValidationDoc {
  PO_NO: number;
  PO_TYPE: 'ITEM';
  SKU: string;
  LINE_NO: number;
  SERIES: string;
}

export interface IBatchItem {
  lineNum: number;
  itemCode: string;
  qtyGr: number;
  qtyGrCtn: number;
  expDate: string;
}

export interface IDetailItem {
  lineNum: number;
  itemCode: string;
  itemName: string;
  qty: number;
  qtyCtn: number;
  qtyGr: number;
  qtyGrCtn: number;
  batches: IBatchItem[]
}

export interface IResDetailItems extends HeaderPoDocument {
  items: IDetailItem[]
}


export interface ILocalPo {
  PO_NO: number;
  LINE_NO: number;
  SKU: string;
  COMPANY_ID: typeCompany;
  QTY: number;
  ismatch: null | number;
  jo_status: null | number;
  is_success: null | number;
  name_file: string;
}

export interface IPoColdspace {
  SERIES?: string;
  COMP_CODE: string | number;
  PO_NO: number | string;
  PO_TYPE: trkTypInbound;
  PO_DATE: string;
  PO_DEL: string;
  VENDOR: string;
  VNAME: string;
  LINE_NO: number;
  SKU: string;
  SKU_1: string;
  DESC: string;
  QTY: number;
  FIELD10: string;
  LOT: string;
  ExpDate: string;
  QTY_KG: string | null;   
  POREQ: string; 
  WERKS: string;  
}

export interface IPoUpload extends IPoColdspace {
  is_upload?: number;
  name_file?: string;
  status?: number;
  path_file?: string;
  created_by?: string; 
  COMPANY_ID:typeCompany;
}
 
export type GroupedPo = Record<string, Record<string, IPoColdspace[]>>;

export interface GroupPoByOrderTypeResult {
  dataPre: GroupedPo;
  dataOri: GroupedPo;
}

export interface IAffectedInsertPoLocal {
  id: number;
  PO_NO: number;
  PO_DATE: string;
  vendor: string;
  SKU: string;
  SKU_1: string;
  COMPANY_ID: typeCompany;
}

export interface IPOlocalKeyDelete {
  PO_NO: number; 
  PO_TYPE: string;
  COMP_CODE: number;
  COMPANY_ID: typeCompany;
} 
 
export interface ILocalLastUploadPo {
  DO_NO: number;
  ORDER_TYPE: 'ITEM'; 
  COMPANY_ID: typeCompany; 
  created_by: string; 
}

export interface IProgresCheckPo { 
  COMP_CODE: number;
  PO_NO: number | string;
  name_file: string;
  created_at: string;
  is_success: null | number;
  PO_TYPE: 'ITEM'; 
  created_at_time: string;
  is_new_sku: 0 | 1  
  SERIES: string; 
  companyId: typeCompany;
}
 