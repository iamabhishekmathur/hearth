import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireOrg } from '../middleware/auth.js';
import * as proactivity from '../services/proactivity-service.js';

const router: ReturnType<typeof Router> = Router();

const updateSchema = z.object({ enabled: z.boolean() }).strict();

/**
 * GET / — whether proactive help is offered to the caller, and their own switch
 */
router.get('/', requireAuth, requireOrg, async (req, res, next) => {
  try {
    res.json({ data: await proactivity.getUserStatus(req.user!.id, req.user!.orgId!) });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT / — the caller's own switch. Nobody can set it for someone else.
 */
router.put('/', requireAuth, requireOrg, async (req, res, next) => {
  try {
    const body = updateSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'enabled must be true or false' });
      return;
    }
    const status = await proactivity.setUserEnabled(
      req.user!.id,
      req.user!.orgId!,
      body.data.enabled,
    );
    if (!status) {
      res.status(409).json({ error: 'Proactive help is not turned on for your team' });
      return;
    }
    res.json({ data: status });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /events — what Hearth checked for the caller, and why it did or did not act
 */
router.get('/events', requireAuth, async (req, res, next) => {
  try {
    res.json({ data: await proactivity.listEventsFor(req.user!.id) });
  } catch (err) {
    next(err);
  }
});

export default router;
