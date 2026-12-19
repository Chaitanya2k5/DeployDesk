import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import isEmail from 'validator/lib/isEmail.js';
import { User } from './models/User.js';
import { hashPassword, matchesPassword } from './password.js';

const lifetime = 8 * 60 * 60;
const issuer = 'deploydesk';
const audience = 'deploydesk-api';
const cookieName = 'dd_session';
const invalidLogin = { message: 'Incorrect email or password.' };

export const requestSecurity = (origin) => (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (['POST', 'PATCH', 'DELETE', 'PUT'].includes(req.method)) {
    if (req.get('origin') !== origin) {
      return res.status(403).json({ message: 'Origin not allowed.' });
    }
    if (req.method !== 'DELETE' && !req.is('application/json')) {
      return res.status(415).json({ message: 'Send a JSON request.' });
    }
  }
  next();
};

function readSession(req, secret) {
  try {
    const token = jwt.verify(req.cookies[cookieName], secret, {
      algorithms: ['HS256'],
      issuer,
      audience,
    });
    if (
      typeof token.sub === 'string' &&
      /^[a-f0-9]{24}$/.test(token.sub) &&
      typeof token.jti === 'string' &&
      token.jti &&
      Number.isSafeInteger(token.exp)
    ) {
      return { userId: token.sub, sessionId: token.jti };
    }
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) throw error;
  }
  return null;
}

export const requireUser = (secret) => async (req, res, next) => {
  const session = readSession(req, secret);
  if (session) {
    req.user = await User.findOne({ _id: session.userId, sessionIds: session.sessionId });
  }
  if (!req.user) return res.status(401).json({ message: 'Please sign in.' });
  next();
};

export function authRouter({ secret, secure }) {
  const router = Router();
  const cookie = { httpOnly: true, secure, sameSite: 'lax', path: '/api' };
  const limit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message: 'Too many attempts. Try again in 15 minutes.' },
  });

  function sendSession(res, user, sessionId, status) {
    const token = jwt.sign({}, secret, {
      algorithm: 'HS256',
      issuer,
      audience,
      subject: user.id,
      jwtid: sessionId,
      expiresIn: lifetime,
    });
    res.cookie(cookieName, token, { ...cookie, maxAge: lifetime * 1000 });
    res.status(status).json({ user });
  }

  function credentials(req, res, next) {
    const { email, password } = req.body ?? {};
    const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (normalized.length > 254 || !isEmail(normalized)) {
      return res.status(400).json({ message: 'Enter a valid email address.' });
    }
    if (
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 128 ||
      !password.trim()
    ) {
      return res.status(400).json({ message: 'Use a password with 8 to 128 characters.' });
    }
    req.email = normalized;
    next();
  }

  router.post('/register', limit, credentials, async (req, res) => {
    const { name, password } = req.body;
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
      return res.status(400).json({ message: 'Enter a name of up to 80 characters.' });
    }

    const sessionId = randomUUID();
    try {
      const user = await User.create({
        name: name.trim(),
        email: req.email,
        passwordHash: await hashPassword(password),
        sessionIds: [sessionId],
      });
      sendSession(res, user, sessionId, 201);
    } catch (error) {
      // The unique index also handles simultaneous registrations.
      if (error.code !== 11000) throw error;
      res.status(409).json({ message: 'An account with this email already exists.' });
    }
  });

  router.post('/login', limit, credentials, async (req, res) => {
    const user = await User.findOne({ email: req.email }).select('+passwordHash');
    if (!(await matchesPassword(req.body.password, user?.passwordHash))) {
      return res.status(401).json(invalidLogin);
    }
    const sessionId = randomUUID();
    const update = { $push: { sessionIds: { $each: [sessionId], $slice: -10 } } };
    if (user.passwordHash.startsWith('scrypt-v1:')) {
      update.$set = { passwordHash: await hashPassword(req.body.password) };
    }
    // Never overwrite a credential that changed while verification was running.
    const result = await User.updateOne({ _id: user._id, passwordHash: user.passwordHash }, update);
    if (!result.matchedCount) return res.status(401).json(invalidLogin);
    sendSession(res, user, sessionId, 200);
  });

  router.post('/logout', async (req, res) => {
    const session = readSession(req, secret);
    if (session) {
      await User.updateOne({ _id: session.userId }, { $pull: { sessionIds: session.sessionId } });
    }
    res.clearCookie(cookieName, cookie).sendStatus(204);
  });

  router.get('/me', requireUser(secret), (req, res) => res.json({ user: req.user }));
  return router;
}
