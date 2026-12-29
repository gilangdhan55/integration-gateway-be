import {getSFTP } from '../../lib/sftpClient.js';
import { IFileFtp } from '../../types/ftp.js';
   
const folderCache = new Map<string, IFileFtp[]>();

export const getFileScan = async (remotePath: string, DocNum?: string, forceRefresh = false): Promise<IFileFtp[]> => { 
  if (!forceRefresh && folderCache.has(remotePath)) {
    const cached = folderCache.get(remotePath)!;
    if (!DocNum || DocNum != '') return cached;

    return cached.filter(f =>
      f.name.toLowerCase().includes(DocNum.toLowerCase())
    );
  }

  console.time("getFileScan ftp");
  const sftp = await getSFTP();
  const list = await sftp.list(remotePath);
  console.timeEnd("getFileScan ftp");
 
  folderCache.set(remotePath, list);
  setTimeout(() => folderCache.delete(remotePath), 120_000);
 
  if (!DocNum) return list;
  const cancelDn = /TOS/i;
  return list.filter(f =>
    f.name.toLowerCase().includes(DocNum.toLowerCase()) && !cancelDn.test(f.name)
  );
};

export const getFilesByNames = async (remotePath: string,names: string[]): Promise<IFileFtp[]> => {
  const sftp = await getSFTP();
  const result: IFileFtp[] = [];

  for (const n of names) {
    const path = `${remotePath}/${n}`;

    try {
      const stat = await sftp.stat(path);  
      result.push({
        name: n,
        size: stat.size,
        modifyTime: stat.modifyTime,
        accessTime: stat.accessTime,
        type: stat.isDirectory ? "d" : "-",
      });
    } catch (e: unknown) {
      if(e instanceof Error) console.error(` Error getFilesByNames: `,e.message);
    }
  }

  return result;
};

export const getFilesByNamesSingle = async (remotePath: string,names: string): Promise<IFileFtp|null> => {
  const sftp = await getSFTP();
  let result: IFileFtp;

  const path = `${remotePath}/${names}`;

  try {
    const stat = await sftp.stat(path);  
    result = {
      name: names,
      size: stat.size,
      modifyTime: stat.modifyTime,
      accessTime: stat.accessTime,
      type: stat.isDirectory ? "d" : "-",
      content: await streamFile(path)
    };

    
    return result;
  } catch (e: unknown) {
    // if(e instanceof Error) console.error(` Error getFilesByNamesSingle: `,e.message);
    return null;
  } 
};


export const streamFile = async (remotePath: string) : Promise<string> => { 
    const sftp          = await getSFTP(); 
    const buffer        = await sftp.get(remotePath);
    const content       = buffer.toString('utf-8');
    return content;
}
