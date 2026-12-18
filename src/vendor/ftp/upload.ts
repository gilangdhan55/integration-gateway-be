// import fs from 'fs';  
import {getSFTP } from '../../lib/sftpClient.js';
   
 
export const uploadFile = async (filePath: string, localFileName: string, remoteFileDir: string) => { 
  const remoteFolder = remoteFileDir;
  const localFilePath = filePath;
  
  try {
    // 1. Ambil koneksi SFTP
    const sftp = await getSFTP();

    // 2. Pastikan folder ada
    await sftp.mkdir(remoteFolder, true);

    // 3. Cek apakah file sudah ada
    const remoteFiles = await sftp.list(remoteFolder);
    const fileExists = remoteFiles.some((file) => file.name === localFileName);

    if (fileExists) {
      return {
        status: true,
        title: "File already exists on SFTP",
        message: `File "${localFileName}" already exists on SFTP, upload skipped.`,
        filename: localFileName,
        alreadyExists: true,
      };
    }

    // 4. Upload file
    await sftp.put(localFilePath, `${remoteFolder}/${localFileName}`);

    // 5. Verifikasi upload
    const uploadedFiles = await sftp.list(remoteFolder);
    const isUploaded = uploadedFiles.some((file) => file.name === localFileName);

    if (!isUploaded) {
      return {
        status: false,
        message: `Upload file "${localFileName}" failed to verify.`,
        filename: localFileName,
        alreadyExists: false,
      };
    }

    // 6. Sukses
    return {
      status: true,
      message: `File "${localFileName}" successfully uploaded to SFTP.`,
      title: "File successfully uploaded",
      filename: localFileName,
      alreadyExists: false,
    };
  } catch (err: unknown) {
    if (err instanceof Error) {
      console.error(err.message);
      return {
        status: false,
        message: "Failed to upload file to SFTP " + err.message,
        title: "Upload file failed",
        error: err.message,
      };
    } else {
      console.error(err);
      return {
        status: false,
        message: "Failed to upload file to SFTP " + err,
        title: "Upload file failed",
        error: err,
      };
    }
  }
};

 
export const uploadGeneratedTextFile = async (filePath: string, localFileName: string, key: string) => {
  const envKey = `FTP_INBOX_${key}`;
  const remoteFolder = process.env[envKey] || `./${process.env.FTP_REMOTE_FOLDER}/INBOX/${key}`;
  const localFilePath = filePath;

  try {
    // 1. Ambil koneksi SFTP
    const sftp = await getSFTP();

    // 2. Pastikan folder ada
    await sftp.mkdir(remoteFolder, true);

    // 3. Cek file sudah ada
    const remoteFiles = await sftp.list(remoteFolder);
    const fileExists = remoteFiles.some((file) => file.name === localFileName);

    if (fileExists) {
      // fs.unlinkSync(localFilePath); // optional hapus file lokal
      return {
        status: true,
        title: "File already exists on SFTP",
        message: `File "${localFileName}" already exists on SFTP, upload skipped.`,
        filename: localFileName,
      };
    }

    // 4. Upload file
    await sftp.put(localFilePath, `${remoteFolder}/${localFileName}`);

    // 5. Hapus file lokal (optional)
    // fs.unlinkSync(localFilePath);

    return {
      status: true,
      title: "File successfully uploaded",
      message: `File "${localFileName}" successfully uploaded to SFTP`,
      filename: localFileName,
    };
  } catch (err: unknown) {
    if (err instanceof Error) {
      console.error(err.message);
      return { status: false, message: "Failed to upload file", error: err.message, title: "Failed to upload file" };
    }

    console.error(err);
    return { status: false, message: "Failed to upload file", error: err, title: "Failed to upload file" };
  }
};
