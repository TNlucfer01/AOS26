// AOS26: M05 packages and add-ons (owner only; mounted on the owner group).
// What each route does is described in controllers/package.controller.js.

import { Router } from 'express';
import * as packageController from '../controllers/package.controller.js';

export const packagesRouter = Router();

packagesRouter.get('/packages', packageController.listPackages);
packagesRouter.post('/packages', packageController.createPackage);
packagesRouter.put('/packages/:id', packageController.updatePackage);
packagesRouter.post('/packages/:id/retire', packageController.retirePackage);
packagesRouter.post('/packages/:id/unretire', packageController.unretirePackage);
packagesRouter.delete('/packages/:id', packageController.deletePackage);
packagesRouter.post('/addons', packageController.createAddon);
packagesRouter.put('/addons/:id', packageController.updateAddon);
packagesRouter.delete('/addons/:id', packageController.deleteAddon);
