import { Request, Response, NextFunction } from "express";
import cors from "cors";
import logger from '../config/logger.js';
import print from '../helper/console.js';
// import { getToday } from "../helper/app-helper.js";
const allowedOrigins = [
  "http://localhost:3200", 
  "https://wms.pkserve.com/wms-2/login",
];
const corsOptions: cors.CorsOptions = {
  origin: allowedOrigins,
  credentials: true,
  methods: [
    'GET',
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
    'OPTIONS'
  ],
  allowedHeaders: [
    'Content-Type',
    'Authorization'
  ]
};

export default [
  cors(corsOptions),
  function logRequest(req: Request, _res: Response, next: NextFunction) { 
    // const now = getToday("dd/mm/yyyy hh:ii:ss"); 
    const color = req.method === "GET" ? "info" : req.method === "POST" ? "success" : "warn";
    logger.info(`${print[color]('['+req.method+']')} ${req.url}`);
    next();
  }
];
