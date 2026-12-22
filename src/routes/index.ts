import express from "express";    
import routesApiv1 from "./api/index.js";  
const routes = express.Router(); 


routes.use("/api/v1", routesApiv1);

export default routes;