import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Express, Request, Response } from 'express';

const DATA_DIR = path.resolve(process.cwd(), 'monetization_data');
const STATE_PATH = path.resolve(DATA_DIR, 'state.json');
const SAFE_ACTOR_RE = /^[a-zA-Z0-9_-]{6,128}$/;

const GOOGLE_TEST_IDS = {
  appId: 'ca-app-pub-3940256099942544~3347511713',
  banner: 'ca-app-pub-3940256099942544/6300978111',
  interstitial: 'ca-app-pub-3940256099942544/1033173712',
  rewarded: 'ca-app-pub-3940256099942544/5224354917',
  appOpen: 'ca-app-pub-3940256099942544/9257395921',
};

const DEFAULT_ADMIN_EMAILS = ['jahangir.faiz590@gmail.com', 'furqanrahi97@gmail.com'];

export interface RemoteAdConfig {
  enabled: boolean;
  testMode: boolean;
  bannerHomeEnabled: boolean;
  bannerChatEnabled: boolean;
  interstitialImageEnabled: boolean;
  interstitialVideoEnabled: boolean;
  appOpenEnabled: boolean;
  rewardedEnabled: boolean;
  dailyFreeCredits: number;
  rewardedAdCredits: number;
  dailyRewardLimit: number;
  interstitialCooldownSec: number;
  maxInterstitialsPerDay: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  childDirected: boolean;
  underAgeOfConsent: boolean;
  maxAdContentRating: 'General' | 'ParentalGuidance' | 'Teen' | 'MatureAudience';
  updatedAt: number;
  updatedBy: string;
}

interface ActorCreditLedger {
  actorKey: string;
  dateKey: string;
  dailyFreeRemaining: number;
  bonusCredits: number;
  rewardsClaimedToday: number;
  interstitialsToday: number;
  totalCreditsEarned: number;
  totalCreditsSpent: number;
  lastRewardAt: number;
  lastSeenAt: number;
}

interface RewardNonceEntry {
  nonce: string;
  actorKey: string;
  dateKey: string;
  placement: string;
  createdAt: number;
  expiresAt: number;
  claimed: boolean;
  ssvVerified: boolean;
  ssvTransactionId?: string;
}

interface DailyMetricsBucket {
  dateKey: string;
  activeActors: string[];
  bannerImpressions: number;
  interstitialImpressions: number;
  appOpenImpressions: number;
  rewardedCompletions: number;
  usageCounts: Record<string, number>;
}

interface PersistedState {
  config: RemoteAdConfig;
  ledgers: Record<string, ActorCreditLedger>;
  dailyMetrics: Record<string, DailyMetricsBucket>;
  verifiedSsvTransactions: string[];
}

function getUtcDateKey(ts = Date.now()): string {
  return new Date(ts).toISOString().slice(0, 10);
}

function getDefaultConfig(): RemoteAdConfig {
  const hasProdUnit = Boolean(
    process.env.ADMOB_ANDROID_BANNER_UNIT_ID?.trim() ||
      process.env.ADMOB_ANDROID_REWARDED_UNIT_ID?.trim()
  );
  return {
    enabled: true,
    testMode: !hasProdUnit,
    bannerHomeEnabled: true,
    bannerChatEnabled: true,
    interstitialImageEnabled: true,
    interstitialVideoEnabled: true,
    appOpenEnabled: true,
    rewardedEnabled: true,
    dailyFreeCredits: 15,
    rewardedAdCredits: 5,
    dailyRewardLimit: 6,
    interstitialCooldownSec: 120,
    maxInterstitialsPerDay: 8,
    maintenanceMode: false,
    maintenanceMessage:
      'FURQUAN AI is undergoing scheduled maintenance. Please check back shortly.',
    childDirected: false,
    underAgeOfConsent: false,
    maxAdContentRating: 'Teen',
    updatedAt: Date.now(),
    updatedBy: 'system',
  };
}

let stateCache: PersistedState | null = null;
const pendingNonces = new Map<string, RewardNonceEntry>();

async function loadState(): Promise<PersistedState> {
  if (stateCache) return stateCache;
  try {
    const raw = await fs.readFile(STATE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    stateCache = {
      config: { ...getDefaultConfig(), ...(parsed.config ?? {}) },
      ledgers: parsed.ledgers ?? {},
      dailyMetrics: parsed.dailyMetrics ?? {},
      verifiedSsvTransactions: Array.isArray(parsed.verifiedSsvTransactions)
        ? parsed.verifiedSsvTransactions.slice(-2000)
        : [],
    };
  } catch {
    stateCache = {
      config: getDefaultConfig(),
      ledgers: {},
      dailyMetrics: {},
      verifiedSsvTransactions: [],
    };
  }
  return stateCache;
}

async function saveState(): Promise<void> {
  if (!stateCache) return;
  await fs.mkdir(DATA_DIR, { recursive: true });
  const resolved = path.resolve(STATE_PATH);
  if (!resolved.startsWith(DATA_DIR + path.sep)) return;
  await fs.writeFile(resolved, JSON.stringify(stateCache, null, 2), 'utf8');
}

function resolveAdUnits(testMode: boolean) {
  const prodAppId = process.env.ADMOB_ANDROID_APP_ID?.trim() || '';
  const prodBanner = process.env.ADMOB_ANDROID_BANNER_UNIT_ID?.trim() || '';
  const prodInterstitial = process.env.ADMOB_ANDROID_INTERSTITIAL_UNIT_ID?.trim() || '';
  const prodRewarded = process.env.ADMOB_ANDROID_REWARDED_UNIT_ID?.trim() || '';
  const prodAppOpen = process.env.ADMOB_ANDROID_APP_OPEN_UNIT_ID?.trim() || '';

  const useTest = testMode || (!prodBanner && !prodRewarded && !prodInterstitial);
  return {
    usingTestUnits: useTest,
    productionConfigured: Boolean(prodAppId && prodBanner && prodRewarded),
    appIdConfigured: Boolean(prodAppId && prodAppId !== GOOGLE_TEST_IDS.appId),
    banner: !useTest && prodBanner ? prodBanner : GOOGLE_TEST_IDS.banner,
    interstitial:
      !useTest && prodInterstitial ? prodInterstitial : GOOGLE_TEST_IDS.interstitial,
    rewarded: !useTest && prodRewarded ? prodRewarded : GOOGLE_TEST_IDS.rewarded,
    appOpen: !useTest && prodAppOpen ? prodAppOpen : GOOGLE_TEST_IDS.appOpen,
  };
}

// --- Firebase ID Token Verification (uses public Google x509 certs; zero IAM required) ---

interface VerifiedIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
}

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;
let cachedFirebaseProjectId: string | null = null;

async function getFirebaseProjectId(): Promise<string> {
  if (cachedFirebaseProjectId) return cachedFirebaseProjectId;
  try {
    const raw = await fs.readFile(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const cfg = JSON.parse(raw) as { projectId?: string };
    cachedFirebaseProjectId = cfg.projectId || '';
  } catch {
    cachedFirebaseProjectId = '';
  }
  return cachedFirebaseProjectId;
}

async function getGoogleTokenCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(8000) }
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase verification certificates (${res.status}).`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cc = res.headers.get('cache-control') || '';
  const match = cc.match(/max-age=(\d+)/);
  const maxAgeMs = match ? Number(match[1]) * 1000 : 3600 * 1000;
  cachedCerts = { certs, expiresAt: now + Math.max(60_000, maxAgeMs) };
  return certs;
}

function decodeBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

async function verifyFirebaseBearerToken(req: Request): Promise<VerifiedIdentity | null> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const projectId = await getFirebaseProjectId();
  if (!projectId) return null;

  try {
    const header = JSON.parse(decodeBase64Url(parts[0]).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const certs = await getGoogleTokenCerts();
    const cert = certs[header.kid];
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const sigOk = verifier.verify(cert, decodeBase64Url(parts[2]));
    if (!sigOk) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string') return null;
    if (!payload.exp || payload.exp <= nowSec) return null;

    return {
      uid: payload.sub,
      email: String(payload.email || '').toLowerCase(),
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

function getAllowedAdminEmails(): Set<string> {
  const extra = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_ADMIN_EMAILS, ...extra]);
}

function isAdminIdentity(identity: VerifiedIdentity | null): boolean {
  if (!identity || !identity.emailVerified || !identity.email) return false;
  return getAllowedAdminEmails().has(identity.email.toLowerCase());
}

// --- Google AdMob SSV Public Verifier Keys ---

let cachedSsvKeys: { keys: Map<string, string>; expiresAt: number } | null = null;

async function getAdMobSsvKeys(): Promise<Map<string, string>> {
  const now = Date.now();
  if (cachedSsvKeys && cachedSsvKeys.expiresAt > now) {
    return cachedSsvKeys.keys;
  }
  const res = await fetch('https://gstatic.com/admob/reward/verifier-keys.json', {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`AdMob SSV key fetch failed (${res.status}).`);
  }
  const data = (await res.json()) as {
    keys?: Array<{ keyId?: number | string; pem?: string }>;
  };
  const map = new Map<string, string>();
  for (const k of data.keys ?? []) {
    if (k.keyId != null && k.pem) {
      map.set(String(k.keyId), k.pem);
    }
  }
  cachedSsvKeys = { keys: map, expiresAt: now + 12 * 3600 * 1000 };
  return map;
}

function verifyAdMobSsvSignature(rawQuery: string, signatureB64Url: string, pemKey: string): boolean {
  const sigIndex = rawQuery.indexOf('&signature=');
  const altIndex = rawQuery.indexOf('signature=');
  const cutoff = sigIndex >= 0 ? sigIndex : altIndex;
  if (cutoff <= 0) return false;
  const payloadToVerify = rawQuery.slice(0, cutoff);
  const sigBuf = decodeBase64Url(signatureB64Url);

  const verifier = crypto.createVerify('SHA256');
  verifier.update(payloadToVerify, 'utf8');
  verifier.end();
  return verifier.verify(pemKey, sigBuf);
}

// --- Helpers for Actor Ledger & Telemetry ---

async function resolveActorKey(req: Request): Promise<{ actorKey: string; identity: VerifiedIdentity | null }> {
  const identity = await verifyFirebaseBearerToken(req);
  if (identity?.uid && SAFE_ACTOR_RE.test(identity.uid)) {
    return { actorKey: `uid_${identity.uid}`, identity };
  }
  const devHeader = String(req.headers['x-furquan-device-id'] || '').trim();
  if (SAFE_ACTOR_RE.test(devHeader)) {
    return { actorKey: `dev_${devHeader}`, identity: null };
  }
  return { actorKey: 'dev_default_guest', identity: null };
}

function getOrRolloverLedger(state: PersistedState, actorKey: string): ActorCreditLedger {
  const today = getUtcDateKey();
  const existing = state.ledgers[actorKey];
  if (!existing) {
    const fresh: ActorCreditLedger = {
      actorKey,
      dateKey: today,
      dailyFreeRemaining: state.config.dailyFreeCredits,
      bonusCredits: 0,
      rewardsClaimedToday: 0,
      interstitialsToday: 0,
      totalCreditsEarned: state.config.dailyFreeCredits,
      totalCreditsSpent: 0,
      lastRewardAt: 0,
      lastSeenAt: Date.now(),
    };
    state.ledgers[actorKey] = fresh;
    return fresh;
  }
  if (existing.dateKey !== today) {
    existing.dateKey = today;
    existing.dailyFreeRemaining = state.config.dailyFreeCredits;
    existing.rewardsClaimedToday = 0;
    existing.interstitialsToday = 0;
    existing.totalCreditsEarned += state.config.dailyFreeCredits;
  }
  existing.lastSeenAt = Date.now();
  return existing;
}

function recordDailyMetric(
  state: PersistedState,
  actorKey: string,
  eventType: string,
  placement?: string
): void {
  const today = getUtcDateKey();
  if (!state.dailyMetrics[today]) {
    state.dailyMetrics[today] = {
      dateKey: today,
      activeActors: [],
      bannerImpressions: 0,
      interstitialImpressions: 0,
      appOpenImpressions: 0,
      rewardedCompletions: 0,
      usageCounts: {},
    };
  }
  const bucket = state.dailyMetrics[today];
  if (!bucket.activeActors.includes(actorKey)) {
    bucket.activeActors.push(actorKey);
  }
  switch (eventType) {
    case 'banner_impression':
      bucket.bannerImpressions += 1;
      break;
    case 'interstitial_impression':
      bucket.interstitialImpressions += 1;
      break;
    case 'app_open_impression':
      bucket.appOpenImpressions += 1;
      break;
    case 'rewarded_completed':
      bucket.rewardedCompletions += 1;
      break;
    case 'feature_usage':
      if (placement) {
        const key = placement.slice(0, 48);
        bucket.usageCounts[key] = (bucket.usageCounts[key] || 0) + 1;
      }
      break;
    default:
      break;
  }
}

export function registerMonetizationRoutes(app: Express): void {
  // 1. Public Remote Config + Non-Secret Ad Unit Config
  app.get('/api/monetization/config', async (_req: Request, res: Response) => {
    const state = await loadState();
    const adUnits = resolveAdUnits(state.config.testMode);
    res.json({
      config: state.config,
      adUnits,
      admobReportingConfigured: Boolean(
        process.env.ADMOB_PUBLISHER_ID?.trim() &&
          process.env.ADMOB_REPORTING_ACCESS_TOKEN?.trim()
      ),
      ssvStrictMode: process.env.ADMOB_SSV_VERIFY_STRICT === 'true',
      ssvCallbackPath: '/api/monetization/admob-ssv',
    });
  });

  // 2. Daily Free Credit Balance
  app.get('/api/monetization/credits', async (req: Request, res: Response) => {
    const state = await loadState();
    const { actorKey } = await resolveActorKey(req);
    const ledger = getOrRolloverLedger(state, actorKey);
    recordDailyMetric(state, actorKey, 'active_ping');
    await saveState();

    const totalAvailable = ledger.dailyFreeRemaining + ledger.bonusCredits;
    res.json({
      dateKey: ledger.dateKey,
      dailyFreeRemaining: ledger.dailyFreeRemaining,
      dailyFreeLimit: state.config.dailyFreeCredits,
      bonusCredits: ledger.bonusCredits,
      totalAvailable,
      rewardsClaimedToday: ledger.rewardsClaimedToday,
      dailyRewardLimit: state.config.dailyRewardLimit,
      remainingRewardsToday: Math.max(
        0,
        state.config.dailyRewardLimit - ledger.rewardsClaimedToday
      ),
      rewardedAdCredits: state.config.rewardedAdCredits,
      interstitialsToday: ledger.interstitialsToday,
      maxInterstitialsPerDay: state.config.maxInterstitialsPerDay,
      totalCreditsEarned: ledger.totalCreditsEarned,
      totalCreditsSpent: ledger.totalCreditsSpent,
    });
  });

  // 3. Consume Credits on Heavy AI Task (Fair Usage)
  app.post('/api/monetization/credits/consume', async (req: Request, res: Response) => {
    const state = await loadState();
    const { actorKey } = await resolveActorKey(req);
    const ledger = getOrRolloverLedger(state, actorKey);

    const amount = Math.max(1, Math.min(10, Math.round(Number(req.body?.amount ?? 1))));
    const feature = String(req.body?.feature || 'ai_task').slice(0, 48);
    const totalAvailable = ledger.dailyFreeRemaining + ledger.bonusCredits;

    if (totalAvailable < amount) {
      res.status(429).json({
        error: 'Daily free credits used up. Watch an optional Rewarded Ad for bonus credits.',
        totalAvailable,
        canWatchRewardedAd:
          state.config.enabled &&
          state.config.rewardedEnabled &&
          ledger.rewardsClaimedToday < state.config.dailyRewardLimit,
      });
      return;
    }

    let left = amount;
    const fromDaily = Math.min(ledger.dailyFreeRemaining, left);
    ledger.dailyFreeRemaining -= fromDaily;
    left -= fromDaily;
    if (left > 0) {
      ledger.bonusCredits = Math.max(0, ledger.bonusCredits - left);
    }
    ledger.totalCreditsSpent += amount;

    recordDailyMetric(state, actorKey, 'feature_usage', feature);
    await saveState();

    res.json({
      ok: true,
      consumed: amount,
      dailyFreeRemaining: ledger.dailyFreeRemaining,
      bonusCredits: ledger.bonusCredits,
      totalAvailable: ledger.dailyFreeRemaining + ledger.bonusCredits,
    });
  });

  // 4. Issue Single-Use Reward Nonce Before Opening Rewarded Ad
  app.post('/api/monetization/reward/session', async (req: Request, res: Response) => {
    const state = await loadState();
    if (!state.config.enabled || !state.config.rewardedEnabled) {
      res.status(403).json({ error: 'Rewarded ads are currently disabled by admin configuration.' });
      return;
    }

    const { actorKey } = await resolveActorKey(req);
    const ledger = getOrRolloverLedger(state, actorKey);
    if (ledger.rewardsClaimedToday >= state.config.dailyRewardLimit) {
      res.status(429).json({
        error: `Daily reward limit reached (${state.config.dailyRewardLimit} rewarded ads/day). Free credits refresh tomorrow.`,
      });
      return;
    }

    const now = Date.now();
    for (const [k, entry] of pendingNonces.entries()) {
      if (entry.expiresAt <= now) pendingNonces.delete(k);
    }

    const nonce = crypto.randomBytes(12).toString('hex');
    const placement = String(req.body?.placement || 'credits_hub').slice(0, 48);
    pendingNonces.set(nonce, {
      nonce,
      actorKey,
      dateKey: ledger.dateKey,
      placement,
      createdAt: now,
      expiresAt: now + 15 * 60 * 1000,
      claimed: false,
      ssvVerified: false,
    });

    res.json({
      rewardNonce: nonce,
      actorKey,
      rewardAmount: state.config.rewardedAdCredits,
      expiresInSec: 900,
    });
  });

  // 5. Official Google AdMob Server-Side Verification (SSV) Callback
  app.get('/api/monetization/admob-ssv', async (req: Request, res: Response) => {
    try {
      const qIdx = req.originalUrl.indexOf('?');
      const rawQuery = qIdx >= 0 ? req.originalUrl.slice(qIdx + 1) : '';
      const signature = String(req.query.signature || '');
      const keyId = String(req.query.key_id || '');
      const transactionId = String(req.query.transaction_id || '').trim();
      const customData = String(req.query.custom_data || '').trim();

      if (!rawQuery || !signature || !keyId || !transactionId) {
        res.status(400).send('Missing required AdMob SSV verification parameters.');
        return;
      }

      const keys = await getAdMobSsvKeys();
      const pem = keys.get(keyId);
      if (!pem || !verifyAdMobSsvSignature(rawQuery, signature, pem)) {
        res.status(403).send('Invalid AdMob SSV signature.');
        return;
      }

      const state = await loadState();
      if (state.verifiedSsvTransactions.includes(transactionId)) {
        // Deduplicate retries cleanly per AdMob SSV spec
        res.status(200).send('OK');
        return;
      }
      state.verifiedSsvTransactions.push(transactionId);
      if (state.verifiedSsvTransactions.length > 2000) {
        state.verifiedSsvTransactions = state.verifiedSsvTransactions.slice(-2000);
      }

      const pending = customData ? pendingNonces.get(customData) : undefined;
      if (pending) {
        pending.ssvVerified = true;
        pending.ssvTransactionId = transactionId;
      }
      await saveState();
      res.status(200).send('OK');
    } catch (err) {
      res
        .status(500)
        .send(err instanceof Error ? err.message : 'AdMob SSV verification failed.');
    }
  });

  // 6. Claim Reward ONLY After Verified Rewarded Callback (Anti-Duplicate, Daily Limit Enforced)
  app.post('/api/monetization/reward/claim', async (req: Request, res: Response) => {
    const state = await loadState();
    const { actorKey } = await resolveActorKey(req);
    const ledger = getOrRolloverLedger(state, actorKey);

    const { rewardNonce, adRewardVerified } = (req.body ?? {}) as {
      rewardNonce?: string;
      adRewardVerified?: boolean;
    };

    if (adRewardVerified !== true) {
      res.status(400).json({
        error: 'Credits can only be granted after the rewarded video ad completion callback fires.',
      });
      return;
    }

    const nonceEntry = rewardNonce ? pendingNonces.get(String(rewardNonce).trim()) : undefined;
    if (!nonceEntry) {
      res.status(400).json({ error: 'Invalid or expired reward session token.' });
      return;
    }
    if (nonceEntry.actorKey !== actorKey) {
      res.status(403).json({ error: 'Reward session does not belong to this user.' });
      return;
    }
    if (nonceEntry.claimed) {
      res.status(409).json({ error: 'Duplicate reward claim blocked.' });
      return;
    }
    if (nonceEntry.expiresAt <= Date.now()) {
      pendingNonces.delete(nonceEntry.nonce);
      res.status(410).json({ error: 'Reward session expired.' });
      return;
    }
    if (process.env.ADMOB_SSV_VERIFY_STRICT === 'true' && !nonceEntry.ssvVerified) {
      res.status(409).json({
        error: 'Awaiting Google AdMob Server-Side Verification (SSV) confirmation.',
      });
      return;
    }
    if (ledger.rewardsClaimedToday >= state.config.dailyRewardLimit) {
      res.status(429).json({
        error: `Daily reward limit reached (${state.config.dailyRewardLimit}/day).`,
      });
      return;
    }

    nonceEntry.claimed = true;
    const creditGrant = state.config.rewardedAdCredits;
    ledger.bonusCredits += creditGrant;
    ledger.rewardsClaimedToday += 1;
    ledger.totalCreditsEarned += creditGrant;
    ledger.lastRewardAt = Date.now();

    recordDailyMetric(state, actorKey, 'rewarded_completed', nonceEntry.placement);
    await saveState();

    res.json({
      ok: true,
      grantedCredits: creditGrant,
      ssvVerified: nonceEntry.ssvVerified,
      dailyFreeRemaining: ledger.dailyFreeRemaining,
      bonusCredits: ledger.bonusCredits,
      totalAvailable: ledger.dailyFreeRemaining + ledger.bonusCredits,
      rewardsClaimedToday: ledger.rewardsClaimedToday,
      dailyRewardLimit: state.config.dailyRewardLimit,
      remainingRewardsToday: Math.max(
        0,
        state.config.dailyRewardLimit - ledger.rewardsClaimedToday
      ),
    });
  });

  // 7. Record Real Ad Impression / Usage Telemetry (No Revenue Fabrication)
  app.post('/api/monetization/telemetry', async (req: Request, res: Response) => {
    const state = await loadState();
    const { actorKey } = await resolveActorKey(req);
    const ledger = getOrRolloverLedger(state, actorKey);
    const eventType = String(req.body?.eventType || '');
    const placement = String(req.body?.placement || 'general').slice(0, 48);

    const allowedEvents = new Set([
      'banner_impression',
      'interstitial_impression',
      'app_open_impression',
      'feature_usage',
      'active_ping',
    ]);
    if (!allowedEvents.has(eventType)) {
      res.status(400).json({ error: 'Unsupported telemetry eventType.' });
      return;
    }

    if (eventType === 'interstitial_impression') {
      ledger.interstitialsToday += 1;
    }
    recordDailyMetric(state, actorKey, eventType, placement);
    await saveState();
    res.json({ ok: true });
  });

  // 8. Admin: Verify Admin Access Status
  app.get('/api/monetization/admin/me', async (req: Request, res: Response) => {
    const identity = await verifyFirebaseBearerToken(req);
    const isAdmin = isAdminIdentity(identity);
    res.json({
      authenticated: Boolean(identity),
      email: identity?.email || null,
      emailVerified: Boolean(identity?.emailVerified),
      isAdmin,
    });
  });

  // 9. Admin: Update Remote Config
  app.put('/api/monetization/admin/config', async (req: Request, res: Response) => {
    const identity = await verifyFirebaseBearerToken(req);
    if (!isAdminIdentity(identity)) {
      res.status(403).json({ error: 'Admin privileges required (verified owner Google account).' });
      return;
    }

    const state = await loadState();
    const body = (req.body ?? {}) as Partial<RemoteAdConfig>;
    const clampInt = (val: unknown, fallback: number, min: number, max: number) => {
      const n = Number(val);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
    };

    const allowedRatings = new Set(['General', 'ParentalGuidance', 'Teen', 'MatureAudience']);
    state.config = {
      enabled: typeof body.enabled === 'boolean' ? body.enabled : state.config.enabled,
      testMode: typeof body.testMode === 'boolean' ? body.testMode : state.config.testMode,
      bannerHomeEnabled:
        typeof body.bannerHomeEnabled === 'boolean'
          ? body.bannerHomeEnabled
          : state.config.bannerHomeEnabled,
      bannerChatEnabled:
        typeof body.bannerChatEnabled === 'boolean'
          ? body.bannerChatEnabled
          : state.config.bannerChatEnabled,
      interstitialImageEnabled:
        typeof body.interstitialImageEnabled === 'boolean'
          ? body.interstitialImageEnabled
          : state.config.interstitialImageEnabled,
      interstitialVideoEnabled:
        typeof body.interstitialVideoEnabled === 'boolean'
          ? body.interstitialVideoEnabled
          : state.config.interstitialVideoEnabled,
      appOpenEnabled:
        typeof body.appOpenEnabled === 'boolean'
          ? body.appOpenEnabled
          : state.config.appOpenEnabled,
      rewardedEnabled:
        typeof body.rewardedEnabled === 'boolean'
          ? body.rewardedEnabled
          : state.config.rewardedEnabled,
      dailyFreeCredits: clampInt(body.dailyFreeCredits, state.config.dailyFreeCredits, 1, 100),
      rewardedAdCredits: clampInt(body.rewardedAdCredits, state.config.rewardedAdCredits, 1, 50),
      dailyRewardLimit: clampInt(body.dailyRewardLimit, state.config.dailyRewardLimit, 0, 30),
      interstitialCooldownSec: clampInt(
        body.interstitialCooldownSec,
        state.config.interstitialCooldownSec,
        15,
        3600
      ),
      maxInterstitialsPerDay: clampInt(
        body.maxInterstitialsPerDay,
        state.config.maxInterstitialsPerDay,
        0,
        50
      ),
      maintenanceMode:
        typeof body.maintenanceMode === 'boolean'
          ? body.maintenanceMode
          : state.config.maintenanceMode,
      maintenanceMessage:
        typeof body.maintenanceMessage === 'string'
          ? body.maintenanceMessage.trim().slice(0, 300) || state.config.maintenanceMessage
          : state.config.maintenanceMessage,
      childDirected:
        typeof body.childDirected === 'boolean'
          ? body.childDirected
          : state.config.childDirected,
      underAgeOfConsent:
        typeof body.underAgeOfConsent === 'boolean'
          ? body.underAgeOfConsent
          : state.config.underAgeOfConsent,
      maxAdContentRating:
        typeof body.maxAdContentRating === 'string' &&
        allowedRatings.has(body.maxAdContentRating)
          ? (body.maxAdContentRating as RemoteAdConfig['maxAdContentRating'])
          : state.config.maxAdContentRating,
      updatedAt: Date.now(),
      updatedBy: identity?.email || identity?.uid || 'admin',
    };

    await saveState();
    res.json({
      config: state.config,
      adUnits: resolveAdUnits(state.config.testMode),
    });
  });

  // 10. Admin: Real Analytics & Official Google AdMob Reporting API Proxy (No Fake Numbers)
  app.get('/api/monetization/admin/analytics', async (req: Request, res: Response) => {
    const identity = await verifyFirebaseBearerToken(req);
    if (!isAdminIdentity(identity)) {
      res.status(403).json({ error: 'Admin privileges required (verified owner Google account).' });
      return;
    }

    const state = await loadState();
    const today = getUtcDateKey();
    const buckets = Object.values(state.dailyMetrics).sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey)
    );

    let bannerImpressions = 0;
    let interstitialImpressions = 0;
    let appOpenImpressions = 0;
    let rewardedCompletions = 0;
    const usageTotals: Record<string, number> = {};

    for (const b of buckets) {
      bannerImpressions += b.bannerImpressions;
      interstitialImpressions += b.interstitialImpressions;
      appOpenImpressions += b.appOpenImpressions;
      rewardedCompletions += b.rewardedCompletions;
      for (const [feat, cnt] of Object.entries(b.usageCounts || {})) {
        usageTotals[feat] = (usageTotals[feat] || 0) + cnt;
      }
    }

    const todayBucket = state.dailyMetrics[today];
    const totalImpressions =
      bannerImpressions + interstitialImpressions + appOpenImpressions + rewardedCompletions;

    // Official Google AdMob Network Reporting API (only queried when credentials are provided)
    const publisherId = (process.env.ADMOB_PUBLISHER_ID || '').trim();
    const reportingToken = (process.env.ADMOB_REPORTING_ACCESS_TOKEN || '').trim();

    let admobReporting: {
      connected: boolean;
      publisherId: string | null;
      estimatedEarnings: number | null;
      monthlyEarnings: number | null;
      currencyCode: string;
      admobImpressions: number | null;
      admobClicks: number | null;
      formatBreakdown: Array<{ format: string; impressions: number; earnings: number }>;
      message: string;
    } = {
      connected: false,
      publisherId: publisherId || null,
      estimatedEarnings: null,
      monthlyEarnings: null,
      currencyCode: 'USD',
      admobImpressions: null,
      admobClicks: null,
      formatBreakdown: [],
      message:
        'Official Google AdMob Reporting API credentials (ADMOB_PUBLISHER_ID and ADMOB_REPORTING_ACCESS_TOKEN) are not configured. Revenue stays unavailable rather than fabricated.',
    };

    if (publisherId && /^pub-[0-9]{10,24}$/.test(publisherId) && reportingToken) {
      try {
        const now = new Date();
        const startMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
        const reportRes = await fetch(
          `https://admob.googleapis.com/v1/accounts/${publisherId}/networkReport:generate`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${reportingToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              reportSpec: {
                dateRange: {
                  startDate: {
                    year: startMonth.getUTCFullYear(),
                    month: startMonth.getUTCMonth() + 1,
                    day: 1,
                  },
                  endDate: {
                    year: now.getUTCFullYear(),
                    month: now.getUTCMonth() + 1,
                    day: now.getUTCDate(),
                  },
                },
                dimensions: ['FORMAT'],
                metrics: ['ESTIMATED_EARNINGS', 'IMPRESSIONS', 'CLICKS'],
              },
            }),
            signal: AbortSignal.timeout(12000),
          }
        );

        if (reportRes.ok) {
          const rows = (await reportRes.json()) as Array<{
            row?: {
              dimensionValues?: { FORMAT?: { value?: string } };
              metricValues?: {
                ESTIMATED_EARNINGS?: { microsValue?: string };
                IMPRESSIONS?: { integerValue?: string };
                CLICKS?: { integerValue?: string };
              };
            };
          }>;
          let sumMicros = 0;
          let sumImp = 0;
          let sumClicks = 0;
          const formatBreakdown: Array<{ format: string; impressions: number; earnings: number }> = [];

          for (const item of rows) {
            const mv = item.row?.metricValues;
            if (!mv) continue;
            const micros = Number(mv.ESTIMATED_EARNINGS?.microsValue || 0);
            const imp = Number(mv.IMPRESSIONS?.integerValue || 0);
            const clicks = Number(mv.CLICKS?.integerValue || 0);
            sumMicros += micros;
            sumImp += imp;
            sumClicks += clicks;
            formatBreakdown.push({
              format: item.row?.dimensionValues?.FORMAT?.value || 'UNKNOWN',
              impressions: imp,
              earnings: Number((micros / 1_000_000).toFixed(4)),
            });
          }

          const monthly = Number((sumMicros / 1_000_000).toFixed(2));
          admobReporting = {
            connected: true,
            publisherId,
            estimatedEarnings: monthly,
            monthlyEarnings: monthly,
            currencyCode: 'USD',
            admobImpressions: sumImp,
            admobClicks: sumClicks,
            formatBreakdown,
            message: 'Live metrics fetched from Official Google AdMob Network Reporting API.',
          };
        } else {
          const errTxt = await reportRes.text().catch(() => '');
          admobReporting.message = `AdMob Reporting API returned HTTP ${reportRes.status}: ${errTxt.slice(0, 160)}`;
        }
      } catch (err) {
        admobReporting.message = `AdMob Reporting API unreachable: ${err instanceof Error ? err.message : 'Network error'}`;
      }
    }

    res.json({
      summary: {
        totalUsers: Object.keys(state.ledgers).length,
        dailyActiveUsers: todayBucket?.activeActors.length ?? 0,
        totalImpressions,
        bannerImpressions,
        interstitialImpressions,
        appOpenImpressions,
        rewardedCompletions,
      },
      usageStats: usageTotals,
      dailyBreakdown: buckets.slice(0, 14).map((b) => ({
        dateKey: b.dateKey,
        dau: b.activeActors.length,
        bannerImpressions: b.bannerImpressions,
        interstitialImpressions: b.interstitialImpressions,
        appOpenImpressions: b.appOpenImpressions,
        rewardedCompletions: b.rewardedCompletions,
      })),
      admobReporting,
      config: state.config,
      adUnits: resolveAdUnits(state.config.testMode),
    });
  });
}
