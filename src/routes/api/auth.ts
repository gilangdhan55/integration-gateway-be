import express from "express";     
import AuthController from "../../controller/api/auth.js";

import { authenticate } from "../../middleware/authenticate.js";

const authRoutes = express.Router(); 
   
authRoutes.post("/login" , AuthController.login); 
authRoutes.post("/logout" , AuthController.logout);
authRoutes.post("/refresh" , AuthController.refresh);

authRoutes.get("/list", AuthController.companyList);
authRoutes.patch("/change-company", authenticate, AuthController.changeCompany);

export default authRoutes;