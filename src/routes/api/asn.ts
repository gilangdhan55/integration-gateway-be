import express from 'express';
import asnController from '../../controller/api/asnController.js';
import { authenticate } from '../../middleware/authenticate.js';

const asnRoutes = express.Router();

asnRoutes.post('/load', authenticate, asnController.loadDocuments);
asnRoutes.post("/search",authenticate, asnController.searchDocuments);
asnRoutes.post("/upload",authenticate, asnController.uploadDocuments);
asnRoutes.post("/detail", authenticate, asnController.detailDocuments);

export default asnRoutes;
