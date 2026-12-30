import express from 'express'; 
import doRoutes from './do.js';
import ftpRoutes from './ftp.js';
import poRoutes from './po.js';

const autoRoutes = express.Router();

autoRoutes.use('/do', doRoutes); 
autoRoutes.use('/po', poRoutes); 
autoRoutes.use('/ftp', ftpRoutes); 

export default autoRoutes;
