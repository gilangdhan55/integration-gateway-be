import app from './app.js';
import { env } from './config/env.js';
// import print from './helper/console.js';

// import pinoHttpModule from 'pino-http';

// const pinoHttp = pinoHttpModule.default;
import logger from './config/logger.js';
 

logger.info('[Server] Server Started');

app.listen(env.PORT,"0.0.0.0" ,() => {
    logger.info(`[Server] Server running on port ${env.PORT} http://localhost:${env.PORT}`);
});