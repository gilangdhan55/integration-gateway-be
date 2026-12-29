import { trkTypeOutbond, trkTypInbound, typeCompany } from "./base.js";

export interface IFileName {
  code: string;
  name: string;
  docNum?: number | string;
  trkType?: trkTypeOutbond | trkTypInbound;
}

export interface IFileFtp {
  name: string;
  type: string;
  size: number;
  modifyTime: number;
  accessTime: number;
  content?: string; 
}

export interface IResulUploadFIle {
  status: boolean;
  message?: string;
  title?: string;
  fileName?: string; 
  doc_no?: string | number;
  time?: string;
}

export interface IFtpCheckPayload {
  compCode: string;
  docNum: string;
  trkType: trkTypeOutbond | trkTypInbound;
  series: string;
  basePath: string;
  historyPath: string;
  errorPath: string;
  companyId: typeCompany;
  fileName: string;
  uploadAt: string;
}

export interface IFTPCheckResult extends IFtpCheckPayload{ 
  checkBasePath:  { status: true; data: IFileFtp } | { status: false; message: string };
  checkHistoryPath:  { status: true; data: IFileFtp } | { status: false; message: string };
  checkErrorPath:  { status: true; data: IFileFtp } | { status: false; message: string };
}