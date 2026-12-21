export type trkTypeOutbond  =  'ITEM' | 'N-STO' | 'PROD' | 'RPLC' | 'SMPL' | 'LSTG';
export type trkTypInbound   =  'ITEM' | 'N-STO' | 'PROD' | 'RPLC' | 'TY' | 'N-TY';
export type typeCompCode    = '1107' | '1108' | '1109' | '1110';
export type docTypes        = 'do'|'sto'|'po'| 'asn';
export type statusDoc       = 'Waiting' | 'Waiting Upload Sku' | 'Waiting Upload Outlet' | 'Failed' | 'Success';
export type companyIdType   = 'pandurasa_id' | 'triboga_id' | 'tsap3_id' | 'wms_id';
export type companyDbType   = 'pandurasa_live' | 'triboga' | 'tsap3' | 'wms_live'; 
export type NeedDnGrStatus  = 'between' | 'need gr' | 'need dn' | 'uknown';
export type docCodeTypes    = 'do' | 'asn' | 'sto' | 'po';
export type operatorExec    = '='|'in'|'like'|'between';

export const allowedOrderTypeDoc = ['ITEM', 'IT', 'STO', 'N-TY', 'SMPL', 'BUND', 'LSTG', 'PROD-S', 'PROD-D', 'RPLC', 'PROD'] as const;
export type trkTypeDocType = (typeof allowedOrderTypeDoc)[number];

export interface documentsTypesOrder {
  code: docTypes;
  orderType: string;
  name: string;
  isdefaul: 0 | 1;
}

export interface docUploadPayload {
  docNum: string;
  companyId: companyIdType;
  orderType: trkTypeDocType;
  series?: string | null;
  userId: string;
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
 