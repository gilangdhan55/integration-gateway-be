import path from "path";
import fs from "fs";
import { promises as fsp } from "fs";
import { IItemSap } from "../types/item.js";
import { getToday } from "./date-helper.js";
import { IFileFtp, IFileName, IResulUploadFIle } from "../types/ftp.js";
import { env } from '../config/env.js';
import { uploadFile } from "../vendor/ftp/upload.js";
import logger from "../config/logger.js";
import { GroupPoByOrderTypeResult, IPoColdspace } from "../types/po.js";
import { typeCompany } from "../types/base.js";
import { IOutletSap } from "../types/outlet.js";
import { GroupDoByOrderTypeResult, IDoColdspace } from "../types/do.js";
import { GroupStoByOrderTypeResult, IStoColdspace } from "../types/sto.js";
import { GroupAsnByOrderTypeResult, IAsnColdspace } from "../types/asn.js";
import { getFilesByNamesSingle } from "../vendor/ftp/download.js";

const  { NODE_ENV } = env;
const allowedSave:Array<string>  = ['pandurasa_id','triboga_id'];

export async function saveFiles(
  folderPath: string,
  fileNameList: IFileName[],
  txtFiles: Record<string, string>,
  respon: IResulUploadFIle[],
  remoteFolder: string,
  companyId: typeCompany,
  docNo?: string | number,
  needNumber: boolean = false, 
  updated: boolean = false,
) {
  logger.info(`[FTP] Menyimpan file ke folder: ${folderPath}`); 
  for (const file of fileNameList) {
    const dataTxt = txtFiles[file.code];
    const stoNo   = dataTxt?.split('\n')[0].split('|')[0].trim();
    
    if (!dataTxt) continue;

    const filePath = path.join(folderPath, file.name);
    await fsp.writeFile(filePath, dataTxt);
    
    let result;
    if(NODE_ENV === "developments" || !allowedSave.includes(companyId)){
      result =  {
        status: true,
        message: `File ${docNo} - ${file.name} tidak di upload karna sedang di mode staging`,
        title: `Document ${docNo} pending upload`,
        filename: file.name,
      }
    }else{
      if(!updated) { 
        result = await uploadFile(filePath, file.name, remoteFolder); 
      }else{ 
        result = {
          status: true,
          message: `File ${docNo} - ${file.name} akan diupload ke SFTP oleh background service`,
          title: `Document ${docNo} pending upload`,
          filename: file.name,
        }
      }
    }
   
    const res : IResulUploadFIle  = {
      status: result.status,
      message: result.message,
      title: result.title ?? file.name,
      fileName: file.name,
      time: getToday('yyyy-mm-dd hh:ii:ss'),
      doc_no: docNo || stoNo || ''
    }

    if(needNumber) {
      res.doc_no = docNo || stoNo || '';
    }
    respon.push(res); 

    console.log(`File ${file.name} disimpan di ${folderPath}`);

    if(NODE_ENV === "development") {
      fsp.unlink(filePath)
    }
  }   
}

export const mappingTxtProduct = (data: IItemSap[], kode: string) : string => {
  return data
  .filter((item: IItemSap) => Number(item.is_update) === Number(kode))
  .map((item: IItemSap) => {
    const {
      Customer_PLU_code,
      Long_Description,
      ORDER_UNIT,
      stock_unit,
      Pack_Size,
      Ruang,
      Category,
      Storage_Live,
      BARCODE_ID,
      Length,
      Width,
      Height,
      Weight,
      Status,
      Customer,
      Movement_Type,
      Currency,
      Tracking,
      Critical_Days,
      Location,
      Volume_Unit,
      Weight_UOM,
      Storage_Temp_From,
      Storage_Temp_To,
      Shelf_Life,
      Critical_Days1,
      Volume_UOM,
    } = item;
    return `${Customer_PLU_code}|${Long_Description}|${ORDER_UNIT}|${item["C/F"]}|${stock_unit}|${Pack_Size}|${Ruang}|${Category}|${Storage_Live}|${BARCODE_ID}|${Length}|${Width}|${Height}|${Weight}|${Status}|${Customer}|${Movement_Type}|${Currency}|${Tracking}|${Critical_Days}|${Location}|${Volume_Unit}|${Weight_UOM}|${Storage_Temp_From}|${Storage_Temp_To}|${Shelf_Life}|${Critical_Days1}|${Volume_UOM}`;
  })
  .join("\n");
}

export const mappingTxtOutlet = (data: IOutletSap[], kode: string) : string => {
  return data.filter((item: IOutletSap) => Number(item.is_update) ===  Number(kode)).map((item: IOutletSap) => {
    const {Company_Code,Carrier_Code, Subgroup, Ship_Point_ID,Ship_Point_Description, ADDRESS, ADDRESS2, ADDRESS3, Postal_Code, Phone_Number, fax, Contact_Person, Method_pick, Min_Exp_day, Type_tax, long, Lat, Dist, Outlet_ID}
      = item;
      return `${Company_Code}|${Carrier_Code}|${Subgroup}|${Ship_Point_ID}|${Ship_Point_Description}|${ADDRESS}|${ADDRESS2}|${ADDRESS3}|${Postal_Code}|${Phone_Number}|${fax}|${Contact_Person}|${Method_pick}|${Min_Exp_day}|${Type_tax}|${long}|${Lat}|${Dist}|${Outlet_ID}`
  }).join('\n'); 
}

export const mappingTxtPO = (data: IPoColdspace[], kode: string, company: typeCompany) : string => {
  return data.filter((item: IPoColdspace) => Number(item.COMP_CODE) ===  Number(kode)).map((item: IPoColdspace) => {  
    const {  PO_NO, PO_TYPE, PO_DATE, PO_DEL, VENDOR, SKU, SKU_1, COMP_CODE, VNAME, LINE_NO, DESC, QTY, FIELD10, LOT, WERKS, POREQ, ExpDate,QTY_KG,
    } = item;  
    const poNo = company === 'triboga_id' ? `${PO_NO}#TSAP` : PO_NO; 
    return `${COMP_CODE}|${String(poNo).substring(0,23)}|${PO_TYPE.toUpperCase()}|${PO_DATE}|${PO_DEL}|${VENDOR}|${VNAME}|${LINE_NO}|${SKU.toUpperCase()}|${SKU_1}|${DESC}|${QTY}|${FIELD10}|${LOT}|${ExpDate}|${WERKS}|${QTY_KG}|${POREQ}`;
  }).join('\n'); 
}

export const mappingTxtDO = async (data: IDoColdspace[], kode: string, company: typeCompany) : Promise<string> => {
  const filteredData = data.filter((item: IDoColdspace) => Number(item.COMP_CODE) === Number(kode));

  const mappedData = await Promise.all(
    filteredData.map(async (item: IDoColdspace) => {
      const {
        COMP_CODE, DO_NO, STO_NO, ORDER_TYPE, DO_DATE, DEL_DATE, SUP_SITE, SITE, LINE_NO,
        SKU, QTY, LOT, PRICE, ADDRESS, ADDRESS2, URGENT, ETA, GENCOMM, CUST_INST,
        MED_TYPE, MED_REASON, CONSIGNEE_DESC, PO_EXPIRY_DATE, OUTLETID, CARRIER_NAME, SERVICE_TYPE
      } = item;

      const DODATE  = await getToday('yyyymmdd', DO_DATE);
      const DELDATE = await getToday('yyyymmdd', DEL_DATE); 
      const doNo    = company === 'triboga_id' ? `${DO_NO}#TSAP` : DO_NO; 

      return `${COMP_CODE}|${doNo}|${STO_NO}|${ORDER_TYPE}|${DODATE}|${DELDATE}|${SUP_SITE}|${SITE}|${LINE_NO}|${SKU}|${QTY}|${LOT}|${PRICE}|${ADDRESS}|${ADDRESS2}|${URGENT}|${ETA}|${GENCOMM ? GENCOMM.replace(/Based On Sales Quotations\s+\d+\./i, "").trim().substring(0, 60) : GENCOMM}|${CUST_INST}|${OUTLETID}|${PO_EXPIRY_DATE}|${MED_TYPE}|${MED_REASON}|${CONSIGNEE_DESC}|${CARRIER_NAME}|${SERVICE_TYPE}`;
    })
  );

  return mappedData.join('\n');
}

export const mappingTxtSTO = (data: IStoColdspace[], kode: string, cycleCount: number, company: typeCompany) : string => {
  return data.filter((item: IStoColdspace) => Number(item.COMP_CODE) ===  Number(kode)).map((item: IStoColdspace) => {  
      const {STO_NO,STO_DATE,DEL_DATE,COMP_CODE_SUPP, COMP_CODE_SUPP_DESC, COMP_CODE_RCV, COMP_CODE_RCV_DESC, LINE_NO, SKU, SKU_DESC, QTY, UOM, SKU_QUALITY, LOT, GENCOMM} = item;  
      
      const stoNo    = company === 'triboga_id' ? `${STO_NO}#TSAP` : STO_NO; 

      return  `${cycleCount > 0 ? stoNo + `#${cycleCount}` : stoNo}|${STO_DATE}|${DEL_DATE}|${COMP_CODE_SUPP}|${COMP_CODE_SUPP_DESC}|${COMP_CODE_RCV}|${COMP_CODE_RCV_DESC}|${LINE_NO}|${SKU}|${SKU_DESC}|${QTY}|${UOM}|${SKU_QUALITY}|${LOT}|${GENCOMM ? GENCOMM.replace(/\bCOLD SPACE DRY BALI\b\s*/i, "").trim().substring(0, 60) : GENCOMM}`;
  }).join('\n'); 
}

export const mappingTxtAsn = (data: IAsnColdspace[], kode: string, company: typeCompany) : string => {
  return data.filter((item: IAsnColdspace) => Number(item.COMP_CODE) ===  Number(kode)).map((item: IAsnColdspace) => {  
    const {ASN_DOC_NO,COMP_CODE,ASN_TYPE,ASN_DATE,SKU,ETA,SITE,SUP_SITE,LINE_NO,DESC,QTY,UOM,LOT,GENCOMM,CONSIGNEE_DESC, Reff_now} = item;  
    
    const asnNo    = company === 'triboga_id' ? `${ASN_DOC_NO}#TSAP` : ASN_DOC_NO; 

    return  `${asnNo}|${COMP_CODE}|${ASN_TYPE}|${ASN_DATE}|${ETA}|${SITE}|${SUP_SITE}|${LINE_NO}|${SKU}|${DESC.substring(0, 40)}|${QTY}|${UOM}|${LOT}|${GENCOMM?.substring(0,50)}|${CONSIGNEE_DESC}|${Reff_now ? String(Reff_now).substring(0,30) : ''}`;
  }).join('\n'); 
}

export const generateFileNameMasterTxtSafe = async (key: string, kodeunk: string, folderPath: string): Promise<string> => {
  while (true) {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const h = String(now.getHours()).padStart(2, '0');
    const i = String(now.getMinutes()).padStart(2, '0');
    const s = String(now.getSeconds()).padStart(2, '0');

    const name      = `CStrg_${key}_${kodeunk}_${y}${m}${d}_${h}${i}${s}`;
    // const name = `${key}_${kodeunk}_${y}${m}${d}_${h}${i}${s}`;
    const filePath  = path.join(folderPath, `${name}.txt`);

    if (!fs.existsSync(filePath)) {
      return name;  
    }

    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

export const generateFileNameTxt = (key: string, kodeunk : string) => {
  const now = new Date();

  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const h = String(now.getHours()).padStart(2, '0');
  const i = String(now.getMinutes()).padStart(2, '0');
  const s = String(now.getSeconds()).padStart(2, '0');
  if(!kodeunk) return `${key}_${y}${m}${d}_${h}${i}${s}`;
  return `${key}_${kodeunk}_${y}${m}${d}_${h}${i}${s}`;
}

export const generateFileNameTxtSafe = async (key: string, kodeunk: string, folderPath: string): Promise<string> => {
  while (true) {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const h = String(now.getHours()).padStart(2, '0');
    const i = String(now.getMinutes()).padStart(2, '0');
    const s = String(now.getSeconds()).padStart(2, '0'); 
    const ms = String(now.getMilliseconds()).padStart(3, '0');

    // const name = `${key}_${kodeunk}_${y}${m}${d}_${h}${i}${s}`;
    const name = `${key}_${kodeunk}_${y}${m}${d}_${h}${i}${s}${ms}`;
    const filePath = path.join(folderPath, `${name}.txt`);

    if (!fs.existsSync(filePath)) {
      return name;  
    }

    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

export const groupPoByOrderType = (ftpData: IPoColdspace[]) : GroupPoByOrderTypeResult => {
  const dataPre: Record<string, Record<string, IPoColdspace[]>> = {};
  const dataOri: Record<string, Record<string, IPoColdspace[]>> = {};

  for (const row of ftpData) {
    const { PO_NO, PO_TYPE, COMP_CODE, SERIES } = row;

    // simpan original
    if (!dataOri[PO_TYPE]) dataOri[PO_TYPE] = {};
    if (!dataOri[PO_TYPE][PO_NO]) dataOri[PO_TYPE][PO_NO] = [];
    dataOri[PO_TYPE][PO_NO].push(row);

    // siapkan dataPre
    if (!dataPre[PO_TYPE]) dataPre[PO_TYPE] = {};

    // cek apakah PO_NO + SERIES + COMP_CODE ini sudah ada
    const existingKey = Object.keys(dataPre[PO_TYPE]).find(k => {
      const list = dataPre[PO_TYPE][k];
      return (
        list.some(r => r.PO_NO.toString().startsWith(PO_NO.toString())) &&
        list.some(r => r.COMP_CODE === COMP_CODE)
      );
    });

    let newPoNo = PO_NO;

    if (existingKey) { 
      newPoNo = existingKey;
    } else { 
      if (SERIES) {
        newPoNo = `${PO_NO}#${SERIES}`;
      } else {
        newPoNo = PO_NO;
      }
 
      if (dataPre[PO_TYPE][newPoNo]) {
        newPoNo = SERIES
          ? `${PO_NO}#${SERIES}#${COMP_CODE}`
          : `${PO_NO}#${COMP_CODE}`;
      }
    }

    if (!dataPre[PO_TYPE][newPoNo]) dataPre[PO_TYPE][newPoNo] = [];
    dataPre[PO_TYPE][newPoNo].push({ ...row, PO_NO: newPoNo });
  }

  return { dataPre, dataOri };
}

export const groupDoByOrderType = (ftpData: IDoColdspace[]) : GroupDoByOrderTypeResult => {
  const dataPre: Record<string, Record<string, IDoColdspace[]>> = {};
  const dataOri: Record<string, Record<string, IDoColdspace[]>> = {};

  const dataNotes = new Set<string>(); 
  
  ftpData.map(r => r.GENCOMM.replace(/^Based On Sales Quotations\s+\d+\./i, "").trim().substring(0, 60)).forEach(r => dataNotes.add(r));
  
  for (const row of ftpData) {
    const { DO_NO, ORDER_TYPE, COMP_CODE, LINE_NO, LOT, QTY, SERIES} = row;
    
    if (!dataOri[ORDER_TYPE]) dataOri[ORDER_TYPE] = {};
    if (!dataOri[ORDER_TYPE][DO_NO]) dataOri[ORDER_TYPE][DO_NO] = [];
    dataOri[ORDER_TYPE][DO_NO].push(row);
 
    if (!dataPre[ORDER_TYPE]) dataPre[ORDER_TYPE] = {};
    if (!dataPre[ORDER_TYPE][DO_NO]) dataPre[ORDER_TYPE][DO_NO] = [];
 
    const existingCompCodes = new Set(dataPre[ORDER_TYPE][DO_NO].map(r => r.COMP_CODE));
    existingCompCodes.add(COMP_CODE);
 
    let newDoNo = DO_NO;
    if (SERIES) {
      newDoNo = `${DO_NO}#${SERIES}`;
    }
 
    // if (ORDER_TYPE === "ITEM" || ORDER_TYPE === "BUND") {
      if (existingCompCodes.size > 1) {
        newDoNo = SERIES
          ? `${DO_NO}#${SERIES}#${COMP_CODE}`
          : `${DO_NO}#${COMP_CODE}`;
      }
    // }
 
    const existingIndex = dataPre[ORDER_TYPE][DO_NO].findIndex(
      r => r.LINE_NO === LINE_NO && r.LOT === LOT
    );

    const newRow = { ...row, DO_NO: newDoNo };

    if (existingIndex !== -1) { 
      const existingRow = dataPre[ORDER_TYPE][DO_NO][existingIndex];
      existingRow.QTY += QTY;
    } else { 
      dataPre[ORDER_TYPE][DO_NO].push(newRow);
    }
  }

  return { dataPre, dataOri };
}

export const groupStoByOrderType = (ftpData: IStoColdspace[]) : GroupStoByOrderTypeResult => {
  const dataPre: Record<string, Record<string, IStoColdspace[]>>  = {};
  const dataOri: Record<string, Record<string, IStoColdspace[]>> = {};

  const dataNotes = new Set<string>(); 
  ftpData.map(r => r.GENCOMM.replace(/\bCOLD SPACE DRY BALI\b\s*/i, "").trim().substring(0, 60)).forEach(r => dataNotes.add(r));


  for (const row of ftpData) {
    const { STO_TYPE, STO_NO, COMP_CODE, LINE_NO, LOT, QTY, SERIES } = row;

    // --- Simpan data asli ---
    if (!dataOri[STO_TYPE]) dataOri[STO_TYPE] = {};
    if (!dataOri[STO_TYPE][STO_NO]) dataOri[STO_TYPE][STO_NO] = [];
    dataOri[STO_TYPE][STO_NO].push({ ...row });

    // --- Buat struktur grouping ---
    if (!dataPre[STO_TYPE]) dataPre[STO_TYPE] = {};
    if (!dataPre[STO_TYPE][STO_NO]) dataPre[STO_TYPE][STO_NO] = [];

    // --- Cek DO dengan COMP_CODE berbeda ---
    const existingCompCodes = new Set(dataPre[STO_TYPE][STO_NO].map(r => r.COMP_CODE));
    existingCompCodes.add(COMP_CODE);

    // --- Tentukan STO_NO baru ---
    let newStoNo = STO_NO;
    if (SERIES) newStoNo = `${STO_NO}#${SERIES}`;

    // Kalau ada lebih dari satu comp code → tambahkan juga COMP_CODE di belakang
    if (existingCompCodes.size > 1) {
      newStoNo = SERIES
        ? `${STO_NO}#${SERIES}#${COMP_CODE}`
        : `${STO_NO}#${COMP_CODE}`;
    }

    // --- Cek apakah kombinasi LINE_NO + LOT sudah ada ---
    const existingIndex = dataPre[STO_TYPE][STO_NO].findIndex(
      r => r.LINE_NO === LINE_NO && r.LOT === LOT
    );

    const newRow = { ...row, STO_NO: newStoNo };

    if (existingIndex !== -1) {
      // kalau sudah ada, tambahkan QTY
      dataPre[STO_TYPE][STO_NO][existingIndex].QTY += QTY;
    } else {
      // kalau belum ada, masukkan row baru
      dataPre[STO_TYPE][STO_NO].push(newRow);
    }
  }

  return { dataPre, dataOri };
}

export const groupAsnByAsnType = (
  ftpData: IAsnColdspace[]
) :  GroupAsnByOrderTypeResult=> {
  const dataPre: Record<string, Record<string, IAsnColdspace[]>> = {};
  const dataOri: Record<string, Record<string, IAsnColdspace[]>> = {};

  for (const row of ftpData) {
    const { ASN_TYPE, ASN_DOC_NO, COMP_CODE, LINE_NO, LOT, QTY, SERIES } = row;

    // --- Simpan data asli ---
    if (!dataOri[ASN_TYPE]) dataOri[ASN_TYPE] = {};
    if (!dataOri[ASN_TYPE][ASN_DOC_NO]) dataOri[ASN_TYPE][ASN_DOC_NO] = [];
    dataOri[ASN_TYPE][ASN_DOC_NO].push({ ...row });

    // --- Buat struktur grouping ---
    if (!dataPre[ASN_TYPE]) dataPre[ASN_TYPE] = {};
    if (!dataPre[ASN_TYPE][ASN_DOC_NO]) dataPre[ASN_TYPE][ASN_DOC_NO] = [];

    // --- Cek COMP_CODE berbeda ---
    const existingCompCodes = new Set(dataPre[ASN_TYPE][ASN_DOC_NO].map(r => r.COMP_CODE));
    existingCompCodes.add(COMP_CODE);

    // --- Tentukan ASN_DOC_NO baru ---
    let newAsnNo = ASN_DOC_NO;
    if (SERIES) newAsnNo = `${ASN_DOC_NO}#${SERIES}`;

    // Kalau ada lebih dari 1 COMP_CODE → tambahkan juga COMP_CODE
    if (existingCompCodes.size > 1) {
      newAsnNo = SERIES
        ? `${ASN_DOC_NO}#${SERIES}#${COMP_CODE}`
        : `${ASN_DOC_NO}#${COMP_CODE}`;
    }

    // --- Cek apakah kombinasi LINE_NO + LOT sudah ada ---
    const existingIndex = dataPre[ASN_TYPE][ASN_DOC_NO].findIndex(
      r => r.LINE_NO === LINE_NO && r.LOT === LOT
    );

    const newRow = { ...row, ASN_DOC_NO: newAsnNo, Reff_now: row.ASN_TYPE === 'N-TY' ? newAsnNo : row.Reff_now };

    if (existingIndex !== -1) {
      // kalau sudah ada, tambahkan QTY
      dataPre[ASN_TYPE][ASN_DOC_NO][existingIndex].QTY += QTY;
    } else {
      // kalau belum ada, masukkan row baru
      dataPre[ASN_TYPE][ASN_DOC_NO].push(newRow);
    }
  }

  return { dataPre, dataOri };
}

export const ftpGetFileName = async (
  remoteFolder: string,
  nameFile: string
): Promise<
  | { status: true; data: IFileFtp }
  | { status: false; message: string }
> => {
  const files = await getFilesByNamesSingle(remoteFolder, nameFile);

  if (!files) {
    return { status: false, message: 'File not found' };
  }

  return { status: true, data: files };
};