import { Router } from 'express';
import { requireAuth, requireOwnerOrAdmin } from '../../middleware/auth.js';
import {
  createRoomType,
  deleteRoomType,
  getRoomType,
  listRoomTypes,
  updateRoomType,
} from './roomTypes.controller.js';

const router = Router();

router.use(requireAuth);

router.get('/', listRoomTypes);
router.get('/:id', getRoomType);
router.post('/', requireOwnerOrAdmin, createRoomType);
router.put('/:id', requireOwnerOrAdmin, updateRoomType);
router.delete('/:id', requireOwnerOrAdmin, deleteRoomType);

export default router;
