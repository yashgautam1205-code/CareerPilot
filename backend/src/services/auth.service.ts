import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Prisma, UserStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import { env } from '../config/env.js';
import { getPrismaClient } from '../config/database.js';
import { AppError } from '../utils/app-error.js';

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const BCRYPT_COST = 12;
let dummyPasswordHashPromise: Promise<string> | undefined;

const safeUserSelect = {
  id: true,
  email: true,
  profile: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
    },
  },
} satisfies Prisma.UserSelect;

type SafeUser = Prisma.UserGetPayload<{ select: typeof safeUserSelect }>;

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  user: SafeUser;
}

function database() {
  const client = getPrismaClient();
  if (!client) throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database is not configured.');
  return client;
}

function accessKey(): Uint8Array {
  const secret = env.jwtAccessSecret;
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new AppError(503, 'AUTH_NOT_CONFIGURED', 'Authentication is not configured.');
  }
  return new TextEncoder().encode(secret);
}

function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function dummyPasswordHash(): Promise<string> {
  if (!dummyPasswordHashPromise) {
    dummyPasswordHashPromise = bcrypt.hash(randomBytes(32).toString('hex'), BCRYPT_COST);
  }
  return dummyPasswordHashPromise;
}

async function createAccessToken(userId: string, sessionId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer('careerpilot-ai-api')
    .setAudience('careerpilot-ai-client')
    .setJti(sessionId)
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_TTL)
    .sign(accessKey());
}

async function createSession(user: SafeUser, client: Pick<Prisma.TransactionClient, 'refreshSession'>): Promise<AuthResult> {
  const refreshToken = randomBytes(48).toString('base64url');
  const sessionId = randomUUID();
  const accessToken = await createAccessToken(user.id, sessionId);
  await client.refreshSession.create({
    data: {
      id: sessionId,
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_SESSION_TTL_MS),
    },
  });

  return {
    accessToken,
    refreshToken,
    user,
  };
}

export async function register(input: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  institution?: string | null;
  degreeProgram?: string | null;
  branch?: string | null;
  educationLevel?: string | null;
  semester?: number | null;
  graduationYear?: number | null;
  experienceLevel?: string | null;
  targetCareer?: string | null;
  learningHoursPerWeek?: number | null;
  technicalInterests?: string[];
  skills?: Array<{ skillId: string; proficiency: number }>;
  careerInterestIds?: string[];
}): Promise<AuthResult> {
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
  const userId = randomUUID();

  return database().$transaction(async (transaction) => {
    const skillIds = input.skills?.map((skill) => skill.skillId) ?? [];
    if (skillIds.length && await transaction.skill.count({ where: { id: { in: skillIds } } }) !== skillIds.length) {
      throw new AppError(400, 'INVALID_SKILL_REFERENCE', 'One or more selected skills are unavailable.');
    }
    const careerIds = input.careerInterestIds ?? [];
    if (careerIds.length && await transaction.careerPath.count({
      where: { id: { in: careerIds }, isActive: true },
    }) !== careerIds.length) {
      throw new AppError(400, 'INVALID_CAREER_REFERENCE', 'One or more selected career paths are unavailable.');
    }

    const user = await transaction.user.create({
      data: {
        id: userId,
        email: input.email,
        passwordHash,
        profile: {
          create: {
            firstName: input.firstName,
            lastName: input.lastName,
            institution: input.institution,
            degreeProgram: input.degreeProgram,
            branch: input.branch,
            educationLevel: input.educationLevel,
            semester: input.semester,
            graduationYear: input.graduationYear,
            experienceLevel: input.experienceLevel,
            targetCareer: input.targetCareer,
            learningHoursPerWeek: input.learningHoursPerWeek,
            technicalInterests: input.technicalInterests ?? [],
            ...(input.skills !== undefined ? {
              skills: { create: input.skills.map((skill) => ({ skillId: skill.skillId, proficiency: skill.proficiency })) },
            } : {}),
            ...(input.careerInterestIds !== undefined ? {
              careerInterests: {
                create: input.careerInterestIds.map((careerPathId, sortOrder) => ({ careerPathId, sortOrder })),
              },
            } : {}),
          },
        },
      },
      select: safeUserSelect,
    });
    return createSession(user, transaction);
  });
}

export async function login(input: { email: string; password: string }): Promise<AuthResult> {
  const user = await database().user.findUnique({
    where: { email: input.email },
    include: { profile: true },
  });

  const passwordMatches = await bcrypt.compare(
    input.password,
    user?.passwordHash ?? await dummyPasswordHash(),
  );
  if (
    !user
    || user.status !== UserStatus.ACTIVE
    || !passwordMatches
  ) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }

  const safeUser: SafeUser = {
    id: user.id,
    email: user.email,
    profile: user.profile
      ? { id: user.profile.id, firstName: user.profile.firstName, lastName: user.profile.lastName }
      : null,
  };
  return createSession(safeUser, database());
}

export async function rotateRefreshSession(token: string | undefined): Promise<AuthResult> {
  if (!token) throw new AppError(401, 'INVALID_SESSION', 'A valid session is required.');

  const client = database();
  const session = await client.refreshSession.findUnique({
    where: { tokenHash: hashRefreshToken(token) },
    include: { user: { select: { ...safeUserSelect, status: true } } },
  });
  const now = new Date();
  if (!session || session.revokedAt || session.expiresAt <= now || session.user.status !== UserStatus.ACTIVE) {
    throw new AppError(401, 'INVALID_SESSION', 'A valid session is required.');
  }

  const nextToken = randomBytes(48).toString('base64url');
  const accessToken = await client.$transaction(async (transaction) => {
    const revoked = await transaction.refreshSession.updateMany({
      where: {
        id: session.id,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: { revokedAt: now },
    });
    if (revoked.count !== 1) {
      throw new AppError(401, 'INVALID_SESSION', 'A valid session is required.');
    }
    const nextSessionId = randomUUID();
    const nextAccessToken = await createAccessToken(session.userId, nextSessionId);
    await transaction.refreshSession.create({
      data: {
        id: nextSessionId,
        userId: session.userId,
        tokenHash: hashRefreshToken(nextToken),
        expiresAt: new Date(Date.now() + REFRESH_SESSION_TTL_MS),
      },
    });
    return nextAccessToken;
  });

  const { status: _status, ...safeUser } = session.user;
  return {
    accessToken,
    refreshToken: nextToken,
    user: safeUser,
  };
}

export async function revokeRefreshSession(token: string | undefined): Promise<void> {
  if (!token) return;
  await database().refreshSession.updateMany({
    where: {
      tokenHash: hashRefreshToken(token),
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });
}

export async function verifyAccessToken(token: string): Promise<string> {
  let userId: string;
  let sessionId: string;
  try {
    const { payload } = await jwtVerify(token, accessKey(), {
      algorithms: ['HS256'],
      issuer: 'careerpilot-ai-api',
      audience: 'careerpilot-ai-client',
    });
    if (!payload.sub || !payload.jti) throw new Error('Missing token claims.');
    userId = payload.sub;
    sessionId = payload.jti;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(401, 'INVALID_ACCESS_TOKEN', 'Authentication is required.');
  }

  const session = await database().refreshSession.findFirst({
    where: {
      id: sessionId,
      userId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: {
      user: { select: { id: true, status: true } },
    },
  });
  if (!session || session.user.status !== UserStatus.ACTIVE) {
    throw new AppError(401, 'INVALID_ACCESS_TOKEN', 'Authentication is required.');
  }
  return session.user.id;
}

export async function getCurrentUser(userId: string): Promise<SafeUser> {
  const user = await database().user.findUnique({
    where: { id: userId },
    select: safeUserSelect,
  });
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User was not found.');
  return user;
}
