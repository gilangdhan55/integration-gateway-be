import express from "express";      
import ftpController from "../../controller/api/ftpController.js";

const ftpRoutes = express.Router(); 
   
ftpRoutes.post("/check-file-ftp" , ftpController.checkFileFtp);   


export default ftpRoutes;