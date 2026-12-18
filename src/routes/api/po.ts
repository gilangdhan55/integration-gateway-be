import express from "express";     
import poController from "../../controller/api/poController.js"; 
import { authenticate } from "../../middleware/authenticate.js";

const poRoutes = express.Router(); 
   
poRoutes.post("/load" , authenticate, poController.loadDocuments);  
poRoutes.post("/search", authenticate, poController.searchDocuments);
poRoutes.post("/upload", authenticate, poController.uploadDocuments);
poRoutes.post("/detail", authenticate, poController.detailDocuments);
poRoutes.patch("/proses-gr", authenticate, poController.prosesGrSap);

export default poRoutes;