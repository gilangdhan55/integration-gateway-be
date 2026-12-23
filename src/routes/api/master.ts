import express from "express";      
import MasterController from '../../controller/api/masterController.js';
import { authenticate } from "../../middleware/authenticate.js";

const masterRoutes = express.Router(); 
   
masterRoutes.get("/vendor" , authenticate, MasterController.vendor);  

export default masterRoutes;