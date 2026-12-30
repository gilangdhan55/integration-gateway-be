
import axios from 'axios';
import https from "https"; 
import env from '../config/env.js';
import print from '../helper/console.js';

const agent = new https.Agent({  
  rejectUnauthorized: false // Set to false ONLY for self-signed certs in development
});

const { IP_API, PORT } = env;

export const fetchData = async (method = "POST", endpoint, body) => {  
  try {   
    
    console.log(`${print.info('[HIT]')} http://${IP_API}:${PORT}/${endpoint}`)
    const response = await axios({
      method, 
      url: `http://${IP_API}:${PORT}/${endpoint}`,
      httpsAgent: agent,  
      ...(method.toUpperCase() === "GET" ? { params: body } : { data: body }),
    });

    return { status: true, data: response.data.data };
  } catch (error) { 
    
    return {
       status: false, 
       error: error.response && error.response.data ? error.response.data : error, 
       message: error.response && error.response.data ? error.response.data.message : error
     };
  }
}; 

export function checkFilesInPath(dataRespon, docNum) {
  const regex = new RegExp(`\\b${docNum.toString()}\\b`);

  const paths = [
    { key: "checkBasePath", result: "INBOX" },
    { key: "checkHistoryPath", result: "HISTORY" },
    { key: "checkErrorPath", result: "HISTORY_ERROR" }
  ];

  for (const p of paths) {
    const path = dataRespon[p.key];
    if (path?.status) {
      const stream = path?.data?.stream || "" || path?.data?.content;
       
      if (regex.test(stream)) return p.result;
      return false;
    }
  }

  return false;
}


export const typeTrkUpload = (trkType, documentCode, type = null)  => {
  const filterTrkType = trkType.toLowerCase();

  if(filterTrkType === 'item' && documentCode == 'po') return 'ITEM'; 
  if(filterTrkType === 'item' && documentCode == 'do') return 'ITEM'; 
  if(['smpl', 'lstg'].includes(filterTrkType) && documentCode == 'do') return 'IT'; 
  if(filterTrkType === 'rplc'  && documentCode == 'do') return 'RPLC'; 
  if(filterTrkType === 'prod' && type && type === 's' && documentCode == 'do') return 'PROD-S'; 
  if(filterTrkType === 'prod' && type && type === 'd' && documentCode == 'do') return 'PROD-D'; 

  else false;
}

export const getIntervalMs = () => {
  const hour = new Date().getHours();
  if (hour >= 22 || hour < 6) return 10 * 60 * 1000; // 22:00–06:00 → 10 menit
  if (hour >= 6 && hour < 15) return 1 * 60 * 1000;  // 06:00–15:00 → 1 menit
  return 3 * 60 * 1000;                              // 15:00–22:00 → 3 menit
}