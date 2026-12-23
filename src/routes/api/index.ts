import express from "express";    
import authRoutes from "./auth.js"; 
import poRoutes from "./po.js";
import swaggerUi from 'swagger-ui-express';
import MasterController from '../../controller/api/masterController.js';
import swaggerDocument from '../../../swagger-output.json' with { type: 'json' };
import doRoutes from "./do.js";
import stoRoutes from "./sto.js";
import asnRoutes from "./asn.js";
import combineRoute from "./combine.js";
import { authenticate } from "../../middleware/authenticate.js";
import sseRoutes from "./sse.js";
import masterRoutes from "./master.js";

const routesApiv1 = express.Router(); 
 
routesApiv1.use("/sse", sseRoutes);
routesApiv1.use("/auth", authRoutes);
routesApiv1.use("/company", authRoutes);
routesApiv1.use("/documents/:type", MasterController.documentsLoadType);
routesApiv1.use("/po", poRoutes);
routesApiv1.use("/do", doRoutes);
routesApiv1.use("/sto", stoRoutes);
routesApiv1.use("/asn", asnRoutes);
routesApiv1.use("/combine", combineRoute);
routesApiv1.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
routesApiv1.use("/master", masterRoutes);
routesApiv1.get("/sfrp/summary", authenticate, MasterController.summaryDocuments);
routesApiv1.get("/sfrp/volume", authenticate, MasterController.volumeSummary);
routesApiv1.get("/sfrp/document-status", authenticate, MasterController.documentStatus);
routesApiv1.get("/sfrp/latest-document", authenticate, MasterController.documentLatest);
  
export default routesApiv1;
