import express from "express";     
import doController from "../../controller/api/doController.js"; 
import { authenticate } from "../../middleware/authenticate.js";

const doRoutes = express.Router(); 
   
doRoutes.post("/load" , authenticate, doController.loadDocuments);  
doRoutes.post("/search", authenticate, doController.searchDocuments);
doRoutes.post("/upload", authenticate, doController.uploadDocuments);
doRoutes.post("/detail", authenticate, doController.detailDocuments);


export default doRoutes;