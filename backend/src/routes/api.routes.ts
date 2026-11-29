import { Router } from 'express';
import { assessmentRouter } from './assessment.routes.js';
import { authRouter } from './auth.routes.js';
import { careerRouter } from './career.routes.js';
import { healthRouter } from './health.routes.js';
import { interviewRouter } from './interview.routes.js';
import { mentorRouter } from './mentor.routes.js';
import { profileRouter } from './profile.routes.js';
import { progressRouter } from './progress.routes.js';
import { projectRouter } from './project.routes.js';
import { roadmapRouter } from './roadmap.routes.js';
import { skillGapRouter } from './skill-gap.routes.js';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/careers', careerRouter);
apiRouter.use('/assessments', assessmentRouter);
apiRouter.use('/skill-gaps', skillGapRouter);
apiRouter.use('/roadmaps', roadmapRouter);
apiRouter.use('/projects', projectRouter);
apiRouter.use('/progress', progressRouter);
apiRouter.use('/mentor', mentorRouter);
apiRouter.use('/interviews', interviewRouter);
apiRouter.use('/', profileRouter);