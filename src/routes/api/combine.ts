import express from 'express';
import combineController from '../../controller/api/combineController.js';
import { authenticate } from '../../middleware/authenticate.js';

const combineRoute = express.Router();

combineRoute.post('/load', authenticate, combineController.loadDocuments); 
combineRoute.post("/search", authenticate, combineController.searchDocuments);
combineRoute.post('/detail',  authenticate, combineController.detailDocuments);
combineRoute.patch("/proses-gr", authenticate, combineController.prosesGrSap);

export default combineRoute;
