export type trkTypeOutbond  =  'ITEM' | 'N-STO' | 'PROD' | 'RPLC' | 'SMPL' | 'LSTG' | 'BUND';
export type trkTypInbound   =  'ITEM' | 'N-STO' | 'PROD' | 'RPLC' | 'TY' | 'N-TY';
export type typeCompCode    = '1107' | '1108' | '1109' | '1110';
export type docTypes        = 'do'|'sto'|'po'| 'asn';
export type statusDoc       = 'Waiting' | 'Waiting Upload Sku' | 'Waiting Upload Outlet' | 'Failed' | 'Success';
export type typeCompany   = 'pandurasa_id' | 'triboga_id' | 'tsap3_id' | 'wms_id';
export type typedbName   = 'pandurasa_live' | 'triboga' | 'tsap3' | 'wms_live'; 
export type NeedDnGrStatus  = 'between' | 'need gr' | 'need dn' | 'uknown';
export type docCodeTypes    = 'do' | 'asn' | 'sto' | 'po';
export type operatorExec    = '='|'in'|'like'|'between';

export const allowedOrderTypeDoc  = ['ITEM', 'IT', 'STO', 'N-TY', 'SMPL', 'BUND', 'LSTG', 'PROD-S', 'PROD-D', 'RPLC', 'PROD'] as const;
export const allowedCompanyId     = ['pandurasa_id', 'tsap3_id', 'triboga_id', 'wms_id'] as const;
export const allowedCompanCode    = ['1110', '1109', '1108', '1107'] as const;
export type trkTypeDocType = (typeof allowedOrderTypeDoc)[number];

export interface ICompanyClient {
  name: string;
  companyId: typeCompany; 
}

export interface ICompany {
  name: string;
  companyId: typeCompany;
  dbName: typedbName;
  isActive: 0 | 1;
}

export interface documentsTypesOrder {
  code: docTypes;
  orderType: string;
  name: string;
  isdefaul: 0 | 1;
}

export interface docUploadPayload {
  docNum: string;
  companyId: typeCompany;
  orderType: trkTypeDocType;
  series?: string | null;
  userId: string;
  dbName: typedbName;
}

export interface docReUploadPayload extends docUploadPayload { 
  compCode: typeCompCode;
  trkType: trkTypeDocType;
  series: string;
}

export interface IExecVariable{ 
  operator: '='|'in'|'like'|'between'; 
  docNumCondition: string;
  docNumConditionTo: string | null;
  docNums: (number | string)[];
}

export interface IdocNumValidationResult {
  docNum: string | number;
  existsInLocal: boolean;
  countInLocal: number;
  countInSap: number;
  messsageConfirm: string | string[];
  needConfirm: boolean;
  status: boolean;
  documentCode: docCodeTypes;
}

export interface ISummaryCount {
  today: number;
  last7Days: number;
  last30Days: number;
  typeDoc: docCodeTypes;
}

export interface ISummaryVolume {
  uploadDate: Date | string;
  totalDoc: number;
  typeDoc: docCodeTypes;
}
 
export interface IDocumentStatus {
  todayDoc: number;
  todayDocDn: number;
  todayDocGr: number;
  todayDocDnPost: number;
  todayDocGrPost: number;
  last7DaysDoc: number;
  last7DaysDocDn: number;
  last7DaysDocGr: number;
  last7DaysDocDnPost: number;
  last7DaysDocGrPost: number;
  last30DaysDoc: number;
  last30DaysDocDn: number;
  last30DaysDocGr: number;
  last30DaysDocDnPost: number;
  last30DaysDocGrPost: number;
  typeDoc: docCodeTypes;
}

export interface IDocumentLatest {
  docType: docCodeTypes;
  docNum:  string;
  trkType: trkTypInbound | trkTypeOutbond;
  uploadStatus: statusDoc;
  uploadTime: string;
  uploadAt:string;
}

export interface IVendor {
  vendorCode: string;
  vendorName: string;
}

export interface IUpdateDocPayload {
  docNum: string;
  trkType: trkTypeDocType;
  series: string;
  companyId: typeCompany;
  fileName: string;
  isSuccess: number;
  uploadAt: string;
  compCode: typeCompCode;
  userId: string | number;
}
 
export interface ICheckUpdMaster {
  companyId: typeCompany;
  trkType: trkTypeDocType;
  series: string;
  docNum: string; 
  orderType: trkTypeDocType;
  compCode: typeCompCode;
}

export interface ICheckUpdMasterResult extends ICheckUpdMaster{ 
  isOutletCreated: boolean;
  isSkuCreated: boolean;
}
