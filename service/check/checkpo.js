import env from '../config/env.js';
import { db } from "../config/db.js";  
import { fetchData, checkFilesInPath, typeTrkUpload, getIntervalMs } from '../helper/app-helper.js'; 
import print from  '../helper/console.js';

const {PRIVATE_API, FTP_INBOX_PO } = env;
  
const basePath      = FTP_INBOX_PO;
const historyPath   = `${basePath}/HISTORY`;
const errorPath     = `${basePath}/HISTORY_FILE_ERROR`; 

async function processPO() { 
  const label = `${print.info('[PROCESS]')} CHECK PO`;
  console.time(label);

  try {
    const responsePo = await fetchData(
      "GET",
      `${PRIVATE_API}/po/check-upload?time=${new Date().getTime()}`
    );

    
    if(!responsePo.status) {
      throw new Error(responsePo);
    }

    const { data } = responsePo;
    
    console.log(`${print.info('[INFO]')} Total PO: ${data.length}`);

    const poUpdMaster = data.filter((item) =>  item.is_success === 4  && (item.is_new_sku === 1 || item.is_new_outlet === 1)); 
    const poReupload  = data.filter((item) => item.is_success === 3);
    const poCheck     = data.filter((item) => item.is_success === null || item.is_success === 0);
      
    await Promise.all([ 
      poCheckUpdMaster(poUpdMaster),
      poCheckNormal(poCheck),
      poReuploadFile(poReupload) 
    ]);   

  } catch (error) {
    console.log(error.stack)
  } finally {
    
    console.timeEnd(label);
    const intervalMs = getIntervalMs(); 
    console.log(`${print.info('[INFO]')} Next check DO in ${intervalMs / 1000} seconds`);
    setTimeout(processPO, intervalMs);  
  }

} 

async function poCheckUpdMaster(data) {
  if(data.length < 1) return 0;
  console.log(`${print.info('[STEP]')} poCheckUpdMaster : ${data.length}`);

  const paramCheck = [...new Set(data.map((item) => ({
    docNum: item.PO_NO.toString(),
    companyId: item.companyId,
    orderType: typeTrkUpload(item.PO_TYPE, 'po'),
    companyId: item.companyId, 
    trkType: item.PO_TYPE,
    series: item.SERIES,
    compCode: item.COMP_CODE
  })))];
 
  const result = await fetchData(
    "POST",
    `${PRIVATE_API}/po/check-upload-master?time=${new Date().getTime()}`,
    paramCheck
  );
  
  if(!result.status) return false;
  
  const reUploadData = [];
  for(const row of data){
    const findRow = result.data.find((item) => 
      item.docNum.toString() === row.PO_NO.toString() &&
      item.companyId === row.companyId &&
      item.compCode === row.COMP_CODE
    );
    
    if(!findRow) continue;
    if(row.is_new_sku > 0) { 
      if(findRow.isSkuCreated) reUploadData.push(row);
    } 
  } 
 
  if(reUploadData.length > 0) {
    await poReuploadFile(reUploadData);
  }
}


async function poCheckNormal(data) {
  if(data.length < 1) return 0;
  console.log(`${print.info('[STEP]')} poCheckNormal : ${data.length}`);
  
  const resCheckFile = await fetchData(
    "POST",
    `${PRIVATE_API}/ftp/check-file-ftp?time=${new Date().getTime()}`,
    data.map((item) => ({
      fileName: item.name_file,
      docNum: item.PO_NO.toString(),
      trkType: item.PO_TYPE,
      series: item.SERIES, 
      basePath: basePath,
      historyPath: historyPath,
      errorPath: errorPath, 
      companyId: item.companyId,
      uploadAt: item.created_at_time,
      compCode: item.COMP_CODE,
    }))
  ); 

  if(!resCheckFile.status){
    console.error(resCheckFile?.error?.errors);
    return 0;
  }
  const doData = resCheckFile.data;

  const dataUpdate = [];
  for(const row of doData){
    const folder = await checkFilesInPath(row, row.docNum);
     
    const newRow = {
      docNum: row.docNum,
      trkType: row.trkType,
      fileName: row.fileName,
      companyId: row.companyId,
      series: row.series,
      isSuccess: !folder ? 3 : folder === 'INBOX' ? 0 : folder === 'HISTORY' ? 1 : 2,
      uploadAt: row.uploadAt,
      compCode: row.compCode
    } 
    if(newRow.isSuccess === 0) continue;
    dataUpdate.push(newRow);
  }  
 
  if(dataUpdate.length > 0) { 
    await fetchData(
      "PATCH",
      `${PRIVATE_API}/po/upload-system?time=${new Date().getTime()}`, 
      dataUpdate
    ); 
  }

  return dataUpdate.length;
}

async function poReuploadFile(data) {
  if(data.length < 1) return 0;
  console.log(`${print.info('[STEP]')} poReuploadFile : ${data.length}`);
  
  const param = data.map((item) => ({
    docNum: item.PO_NO.toString(),
    companyId: item.companyId,
    orderType: typeTrkUpload(item.PO_TYPE, 'po'),
    companyId: item.companyId,
    compCode: item.COMP_CODE,
    trkType: item.PO_TYPE,
    series: item.SERIES
  }));
  
  for(const row of param) { 
    await fetchData(
      "POST",
      `${PRIVATE_API}/po/re-upload?time=${new Date().getTime()}`, 
      row
    );   
  } 
}

 

processPO();