import { Router } from 'express';
import { z } from 'zod';
import { PROACTIVE_SOURCES } from '@hearth/shared';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { getOverview, updateOrgProactivity } from '../../services/proactivity-service.js';

const router: ReturnType<typeof Router> = Router();

router.use(requireAuth, requireRole('admin'));

const updateSchema = z
  .object({
    enabled: z.boolean(),
    sources: z.array(z.enum(PROACTIVE_SOURCES)),
    teamIds: z.array(z.string()).nullable(),
  })
  .strict();

/**
 * GET / — the organization's settings, how many people use it, and recent counts
 */
router.get('/', async (req, res, next) => {
  try {
    res.json({ data: await getOverview(req.user!.orgId!) });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT / — turn proactive help on or off, and choose sources and teams
 */
router.put('/', async (req, res, next) => {
  try {
    const body = updateSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'enabled, sources and teamIds are required' });
      return;
    }
    if (!(await updateOrgProactivity(req.user!.orgId!, req.user!.id, body.data))) {
      res.status(400).json({ error: 'Unknown team' });
      return;
    }
    res.json({ data: await getOverview(req.user!.orgId!) });
  } catch (err) {
    next(err);
  }
});

export default router;
