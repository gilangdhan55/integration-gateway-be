import { trkTypeOutbond, trkTypInbound } from "./base.js";

export interface IFileName {
  code: string;
  name: string;
  docNum?: number | string;
  trkType?: trkTypeOutbond | trkTypInbound;
}

export interface IResulUploadFIle {
  status: boolean;
  message?: string;
  title?: string;
  fileName?: string; 
  doc_no?: string | number;
  time?: string;
}