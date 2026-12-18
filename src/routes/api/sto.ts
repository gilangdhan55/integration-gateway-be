import express from "express";     
import stoController from "../../controller/api/stoController.js"; 
import { authenticate } from "../../middleware/authenticate.js";

const stoRoutes = express.Router(); 
   
stoRoutes.post("/load" , authenticate, stoController.loadDocuments);  
stoRoutes.post("/search", authenticate, stoController.searchDocuments);
stoRoutes.post("/upload", authenticate, stoController.uploadDocuments);
stoRoutes.post("/detail", authenticate, stoController.detailDocuments);

export default stoRoutes;