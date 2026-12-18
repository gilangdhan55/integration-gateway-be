import express, { Request, Response, NextFunction  } from "express";   
import helmet from 'helmet';
import compression from 'compression';
import fileUpload from 'express-fileupload';
import router from './routes/index.js';
import frontend from './routes/frontend.js';
import logger from './config/logger.js';
import shield from './middleware/cors.js'; 
import cookieParser from 'cookie-parser';
import { getSFTP  } from "./lib/sftpClient.js";  
import { AppError } from "./utils/AppError.js";
 
const app = express();

async function initApp() {
  try {
    await getSFTP(); 
    logger.info("[SERVER] initApp : App ready, SFTP initialized");
  } catch (err) {
    logger.error("[SERVER] initApp : Failed to init SFTP:");
    console.error(err);
    process.exit(1);  
  }
}

initApp();
 
app.use(shield); 
app.use(cookieParser());
app.use(
  helmet({
    crossOriginResourcePolicy: false
  })
);
 
app.use(compression());
 
 
app.use((req, res, next) => {
  if (["POST", "PUT", "PATCH"].includes(req.method)) {
    express.json({ limit: "50mb" })(req, res, next);
  } else {
    next();
  }
});

 
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

 
app.use(
  fileUpload({
    createParentPath: true,
    limits: {
      fileSize: 20 * 1024 * 1024 // 20 MB
    },
    abortOnLimit: true,
    safeFileNames: true,
    preserveExtension: true
  })
);

 
app.get('/health', (_, res: Response) => {
  res.json({
    success: true,
    message: 'WMS 2 API Running'
  });
});
 
app.use('/', router);
app.use((req, res, next) => {
  if (/^\/api(?:\/|$)/i.test(req.path)) return next();
  frontend(req, res, next);
});
 
app.use((req: Request, res: Response) => {
  logger.error(`[404] ${req.method} ${req.originalUrl}`);
  return res.status(404).json({
      error: "Invalid end point",
      method: req.method,
      path: req.originalUrl,
      status: false
  });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    // pastikan ini SyntaxError dengan tambahan property "status"
    if (
        err instanceof SyntaxError &&
        (err as SyntaxError & { status?: number; body?: unknown }).status === 400 &&
        "body" in (err as SyntaxError & { status?: number; body?: unknown })
    ) {
        console.error("JSON parse error:", err.message);
        return res.status(400).json({
            error: "Invalid JSON format",
            status: false
        });
    }

    console.error("Unexpected error:", err);

    if (res.headersSent) return;

    if (err instanceof AppError) {
        return res.status(err.statusCode).json({
            message: err.message,
            status: false,
        });
    }

    return res.status(500).json({
        message: "Internal Server Error",
        status: false
    });
});

export default app;
