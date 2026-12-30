import express from "express";     
import poController from "../../controller/api/poController.js"; 
import { authenticate } from "../../middleware/authenticate.js";

const poRoutes = express.Router(); 
   
poRoutes.post("/load", authenticate,  poController.loadDocuments);
poRoutes.post("/search", authenticate, poController.searchDocuments);
poRoutes.post("/upload", authenticate, poController.uploadDocuments);
poRoutes.post("/re-upload", poController.reUploadDocuments); // untuk reupload otomatis 
poRoutes.post("/detail", authenticate, poController.detailDocuments);
poRoutes.patch("/proses-gr", authenticate, poController.prosesGrSap);
 
poRoutes.get("/check-upload", poController.checkUploadDoc); 
poRoutes.post("/check-upload-master", poController.checkUpdateMaster);
poRoutes.patch("/upload-system", poController.updateUploadDoc);

export default poRoutes;
