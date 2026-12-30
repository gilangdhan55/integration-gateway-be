import env from '../config/env.js';
import { db } from "../config/db.js";  
import { fetchData, checkFilesInPath, typeTrkUpload, getIntervalMs } from '../helper/app-helper.js'; 
import print from  '../helper/console.js';

const {PRIVATE_API, FTP_INBOX_DO, TB_DO, TB_DN} = env;
  
const basePath      = FTP_INBOX_DO;
const historyPath   = `${basePath}/HISTORY`;
const errorPath     = `${basePath}/HISTORY_FILE_ERROR`; 

async function processDO() { 
  const label = `${print.info('[PROCESS]')} CHECK DO`;
  console.time(label);

  try {
    const responseDo = await fetchData("GET",`${PRIVATE_API}/do/check-upload?time=${new Date().getTime()}`);
    
    if(!responseDo.status) {
      throw new Error(responseDo);
    }

    const { data } = responseDo;
    
    console.log(`${print.info('[INFO]')} Total DO: ${data.length}`);

    const doUpdMaster = data.filter((item) =>  item.is_success === 4  && (item.is_new_sku === 1 || item.is_new_outlet === 1)); 
    const doReupload  = data.filter((item) => item.is_success === 3 && item.total_upload < 3);
    const doCheck     = data.filter((item) => item.is_success === null || item.is_success === 0);
  
    await Promise.all([
      doCheckUpdMaster(doUpdMaster),
      doReuploadFile(doReupload),
      doCheckNormal(doCheck),
    ]);   
  } catch (error) {
    console.log(error.stack)
  } finally {
    
    console.timeEnd(label);
    const intervalMs = getIntervalMs(); 
    console.log(`${print.info('[INFO]')} Next check DO in ${intervalMs / 1000} seconds`);
    setTimeout(processDO, intervalMs); 
  }

}

async function doCheckUpdMaster(data) {
  if(data.length < 1) return 0;
  console.log(`${print.info('[STEP]')} doCheckUpdMaster : ${data.length}`);

  const paramCheck = [...new Set(data.map((item) => ({
    docNum: item.DO_NO,
    companyId: item.companyId,
    orderType: typeTrkUpload(item.ORDER_TYPE, 'do', item.type),
    companyId: item.companyId, 
    trkType: item.ORDER_TYPE,
    series: item.SERIES,
    compCode: item.COMP_CODE
  })))];
  
  const result = await fetchData(
    "POST",
    `${PRIVATE_API}/do/check-upload-master?time=${new Date().getTime()}`,
    paramCheck
  );
 
  if(!result.status) return false;
  
  const reUploadData = [];
  for(const row of data){
    const findRow = result.data.find((item) => 
      item.docNum.toString() === row.DO_NO &&
      item.companyId === row.companyId &&
      item.compCode === row.COMP_CODE
    );
    
    if(!findRow) continue;
    if(row.is_new_outlet > 0) { 
      if(findRow.isOutletCreated) reUploadData.push(row);
    }else if(row.is_new_outlet) {
      if(findRow.isSkuCreated) reUploadData.push(row); 
    }
  } 

  if(reUploadData.length > 0) {
    await doReuploadFile(reUploadData);
  }
}

async function doCheckNormal(data) {
  if(data.length < 1) return 0;
  console.log(`${print.info('[STEP]')} doCheckNormal : ${data.length}`);

  const resCheckFile = await fetchData(
    "POST",
    `${PRIVATE_API}/ftp/check-file-ftp?time=${new Date().getTime()}`,
    data.map((item) => ({
      fileName: item.name_file,
      docNum: item.DO_NO,
      trkType: item.ORDER_TYPE,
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
      `${PRIVATE_API}/do/upload-system?time=${new Date().getTime()}`, 
      dataUpdate
    ); 
  }

  return dataUpdate.length;
}

async function doReuploadFile(data) {
  if(data.length < 1) return 0;
  console.log(`${print.info('[STEP]')} doReuploadFile : ${data.length}`);
  
  const param = data.map((item) => ({
    docNum: item.DO_NO,
    companyId: item.companyId,
    orderType: typeTrkUpload(item.ORDER_TYPE, 'do', item.type),
    companyId: item.companyId,
    compCode: item.COMP_CODE,
    trkType: item.ORDER_TYPE,
    series: item.SERIES
  }));
  
  for(const row of param) {
    await fetchData(
      "POST",
      `${PRIVATE_API}/do/re-upload?time=${new Date().getTime()}`, 
      row
    );   
  } 
}

processDO();