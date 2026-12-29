import express from "express";     
import doController from "../../controller/api/doController.js"; 
import { authenticate } from "../../middleware/authenticate.js";

const doRoutes = express.Router(); 
   
doRoutes.post("/load" , authenticate, doController.loadDocuments);  
doRoutes.post("/search", authenticate, doController.searchDocuments);
doRoutes.post("/upload", authenticate, doController.uploadDocuments);
doRoutes.post("/re-upload", doController.reUploadDocuments); // untuk reupload otomatis 
doRoutes.post("/detail", authenticate, doController.detailDocuments);

doRoutes.get("/check-progress-do", doController.checkProgressDo);
doRoutes.post("/check-upload-master", doController.checkUpdateMaster);
doRoutes.patch("/upload-system", doController.updateUploadDo);


export default doRoutes;
