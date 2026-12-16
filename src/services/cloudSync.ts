import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import type {
  AuditLogEntry,
  ChatMessage,
  ContentProject,
  ConversationThread,
  CreditStatus,
  MemoryItem,
  PersonaId,
  RemoteAdConfig,
  VideoJobItem,
} from '../types/os';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  if (SAFE_ID_REGEX.test(cleaned)) return cleaned;
  return `${fallbackPrefix}_${Date.now()}`;
}

function clampStr(val: string | undefined, max: number, fallback = ''): string {
  const s = (val ?? fallback).trim();
  return s.slice(0, max);
}

function clampList(arr: string[] | undefined, maxItems: number, maxItemLen = 64): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((x) => String(x ?? '').trim().slice(0, maxItemLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'number') return ts;
  return Date.now();
}

export async function signInWithGoogleAccount(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutGoogleAccount(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserProfileDoc(
  uid: string,
  prefs: {
    displayName: string;
    greetingLine: string;
    persona: PersonaId;
    voiceLanguage: 'en-IN' | 'hi-IN' | 'en-US';
  }
): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const path = `users/${safeUid}`;
  const ref = doc(db, 'users', safeUid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: safeUid,
        displayName: clampStr(prefs.displayName, 80, 'Furquan Rahi') || 'Furquan Rahi',
        greetingLine: clampStr(prefs.greetingLine, 120, 'Welcome back') || 'Welcome back',
        persona: prefs.persona,
        voiceLanguage: prefs.voiceLanguage,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: clampStr(prefs.displayName, 80, 'Furquan Rahi') || 'Furquan Rahi',
        greetingLine: clampStr(prefs.greetingLine, 120, 'Welcome back') || 'Welcome back',
        persona: prefs.persona,
        voiceLanguage: prefs.voiceLanguage,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncMemoryToCloud(uid: string, item: MemoryItem): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const memId = sanitizeId(item.id, 'mem');
  const path = `users/${safeUid}/memories/${memId}`;
  try {
    const ref = doc(db, 'users', safeUid, 'memories', memId);
    const snap = await getDoc(ref);
    const base = {
      category: item.category,
      title: clampStr(item.title, 160, 'Memory') || 'Memory',
      content: clampStr(item.content, 4000, '-') || '-',
      tags: clampList(item.tags, 10, 64),
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: safeUid,
        ...base,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, base);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteMemoryFromCloud(uid: string, id: string): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const memId = sanitizeId(id, 'mem');
  const path = `users/${safeUid}/memories/${memId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'memories', memId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function syncConversationHeaderToCloud(
  uid: string,
  thread: ConversationThread
): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const convId = sanitizeId(thread.id, 'chat');
  const path = `users/${safeUid}/conversations/${convId}`;
  try {
    const ref = doc(db, 'users', safeUid, 'conversations', convId);
    const snap = await getDoc(ref);
    const lastText = thread.messages[thread.messages.length - 1]?.text ?? '';
    const title = clampStr(thread.title, 120, 'New Chat') || 'New Chat';
    const preview = clampStr(lastText, 300, '');
    const messageCount = Math.min(5000, Math.max(0, thread.messages.length));

    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: safeUid,
        title,
        preview,
        messageCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        title,
        preview,
        messageCount,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncMessageToCloud(
  uid: string,
  conversationId: string,
  msg: ChatMessage
): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const convId = sanitizeId(conversationId, 'chat');
  const msgId = sanitizeId(msg.id, 'msg');
  const path = `users/${safeUid}/conversations/${convId}/messages/${msgId}`;
  try {
    const ref = doc(db, 'users', safeUid, 'conversations', convId, 'messages', msgId);
    await setDoc(ref, {
      ownerId: safeUid,
      conversationId: convId,
      role: msg.role,
      text: clampStr(msg.text, 12000, '...') || '...',
      modelUsed: clampStr(msg.modelUsed, 80, ''),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteConversationFromCloud(uid: string, conversationId: string): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const convId = sanitizeId(conversationId, 'chat');
  const path = `users/${safeUid}/conversations/${convId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'conversations', convId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function syncContentProjectToCloud(uid: string, proj: ContentProject): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const projId = sanitizeId(proj.id, 'cnt');
  const path = `users/${safeUid}/contentProjects/${projId}`;
  try {
    const ref = doc(db, 'users', safeUid, 'contentProjects', projId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: safeUid,
        title: clampStr(proj.title, 160, 'Untitled') || 'Untitled',
        format: proj.format,
        language: proj.language,
        topic: clampStr(proj.topic, 500, 'General') || 'General',
        hook: clampStr(proj.hook, 1000, ''),
        script: clampStr(proj.script, 8000, ''),
        voiceoverText: clampStr(proj.voiceoverText, 6000, ''),
        videoPrompt: clampStr(proj.videoPrompt, 2000, ''),
        imagePrompt: clampStr(proj.imagePrompt, 2000, ''),
        caption: clampStr(proj.caption, 2000, ''),
        hashtags: clampList(proj.hashtags, 15, 64),
        scheduledDate: clampStr(proj.scheduledDate, 32, ''),
        approvalStatus: 'draft',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateContentStatusInCloud(
  uid: string,
  projectId: string,
  approvalStatus: ContentProject['approvalStatus']
): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const projId = sanitizeId(projectId, 'cnt');
  const path = `users/${safeUid}/contentProjects/${projId}`;
  try {
    await updateDoc(doc(db, 'users', safeUid, 'contentProjects', projId), {
      approvalStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteContentProjectFromCloud(uid: string, projectId: string): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const projId = sanitizeId(projectId, 'cnt');
  const path = `users/${safeUid}/contentProjects/${projId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'contentProjects', projId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function syncAuditLogToCloud(uid: string, entry: AuditLogEntry): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const audId = sanitizeId(entry.id, 'aud');
  const path = `users/${safeUid}/auditLogs/${audId}`;
  try {
    await setDoc(doc(db, 'users', safeUid, 'auditLogs', audId), {
      ownerId: safeUid,
      actionType: clampStr(entry.actionType, 64, 'action') || 'action',
      target: clampStr(entry.target, 160, 'system') || 'system',
      decision: entry.decision,
      detail: clampStr(entry.detail, 600, ''),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function syncVideoJobToCloud(uid: string, job: VideoJobItem): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const jobId = sanitizeId(job.job_id || job.id, 'vid');
  const path = `users/${safeUid}/videoJobs/${jobId}`;
  try {
    const ref = doc(db, 'users', safeUid, 'videoJobs', jobId);
    const snap = await getDoc(ref);
    const safeStatus = job.status;
    const safeError = clampStr(job.error_message, 400, '');
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: safeUid,
        jobId,
        provider: job.provider === 'wan' ? 'wan' : 'ltx',
        spaceId: clampStr(job.space_id, 180, 'Lightricks/ltx-video-distilled') || 'Lightricks/ltx-video-distilled',
        mode: job.mode === 'i2v' ? 'i2v' : 't2v',
        prompt: clampStr(job.prompt, 1500, 'Video generation') || 'Video generation',
        aspectRatio: job.aspect_ratio === '9:16' || job.aspect_ratio === '1:1' ? job.aspect_ratio : '16:9',
        durationSec: Math.max(1, Math.min(12, Math.round(job.duration_sec || 2))),
        resolution: clampStr(job.resolution, 16, '512p') || '512p',
        status: safeStatus,
        errorMessage: safeError,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data()?.status !== 'completed') {
      await updateDoc(ref, {
        status: safeStatus,
        errorMessage: safeError,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteVideoJobFromCloud(uid: string, id: string): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const jobId = sanitizeId(id, 'vid');
  const path = `users/${safeUid}/videoJobs/${jobId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'videoJobs', jobId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function pullCloudVault(uid: string): Promise<{
  memories: MemoryItem[];
  conversations: ConversationThread[];
  contentProjects: ContentProject[];
  auditLogs: AuditLogEntry[];
  videoJobs: VideoJobItem[];
}> {
  const safeUid = sanitizeId(uid, 'usr');

  const memoriesPath = `users/${safeUid}/memories`;
  const conversationsPath = `users/${safeUid}/conversations`;
  const contentPath = `users/${safeUid}/contentProjects`;
  const auditPath = `users/${safeUid}/auditLogs`;
  const videoJobsPath = `users/${safeUid}/videoJobs`;

  let memories: MemoryItem[] = [];
  let conversations: ConversationThread[] = [];
  let contentProjects: ContentProject[] = [];
  let auditLogs: AuditLogEntry[] = [];
  let videoJobs: VideoJobItem[] = [];

  try {
    const memSnap = await getDocs(
      query(
        collection(db, 'users', safeUid, 'memories'),
        where('ownerId', '==', safeUid),
        limit(50)
      )
    );
    memories = memSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          category: data.category,
          title: String(data.title ?? ''),
          content: String(data.content ?? ''),
          tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
          createdAt: toMillis(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, memoriesPath);
  }

  try {
    const convSnap = await getDocs(
      query(
        collection(db, 'users', safeUid, 'conversations'),
        where('ownerId', '==', safeUid),
        limit(20)
      )
    );
    conversations = (
      await Promise.all(
        convSnap.docs.map(async (d) => {
          const data = d.data();
          const msgPath = `users/${safeUid}/conversations/${d.id}/messages`;
          let msgs: ChatMessage[] = [];
          try {
            const msgSnap = await getDocs(
              query(
                collection(db, 'users', safeUid, 'conversations', d.id, 'messages'),
                where('ownerId', '==', safeUid),
                limit(60)
              )
            );
            msgs = msgSnap.docs
              .map((md) => {
                const mdata = md.data();
                return {
                  id: md.id,
                  role: mdata.role,
                  text: String(mdata.text ?? ''),
                  modelUsed: mdata.modelUsed ? String(mdata.modelUsed) : undefined,
                  timestamp: toMillis(mdata.createdAt),
                };
              })
              .sort((a, b) => a.timestamp - b.timestamp);
          } catch (err) {
            handleFirestoreError(err, OperationType.LIST, msgPath);
          }

          return {
            id: d.id,
            title: String(data.title ?? 'Cloud Chat'),
            messages: msgs,
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        })
      )
    ).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, conversationsPath);
  }

  try {
    const cntSnap = await getDocs(
      query(
        collection(db, 'users', safeUid, 'contentProjects'),
        where('ownerId', '==', safeUid),
        limit(30)
      )
    );
    contentProjects = cntSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title ?? ''),
          format: data.format,
          language: data.language,
          topic: String(data.topic ?? ''),
          hook: String(data.hook ?? ''),
          script: String(data.script ?? ''),
          voiceoverText: String(data.voiceoverText ?? ''),
          videoPrompt: String(data.videoPrompt ?? ''),
          imagePrompt: String(data.imagePrompt ?? ''),
          caption: String(data.caption ?? ''),
          hashtags: Array.isArray(data.hashtags) ? data.hashtags.map(String) : [],
          scheduledDate: String(data.scheduledDate ?? ''),
          approvalStatus: data.approvalStatus,
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, contentPath);
  }

  try {
    const audSnap = await getDocs(
      query(
        collection(db, 'users', safeUid, 'auditLogs'),
        where('ownerId', '==', safeUid),
        limit(50)
      )
    );
    auditLogs = audSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          timestamp: toMillis(data.createdAt),
          actionType: String(data.actionType ?? ''),
          target: String(data.target ?? ''),
          decision: data.decision,
          detail: String(data.detail ?? ''),
        };
      })
      .sort((a, b) => b.timestamp - a.timestamp);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, auditPath);
  }

  try {
    const vidSnap = await getDocs(
      query(
        collection(db, 'users', safeUid, 'videoJobs'),
        where('ownerId', '==', safeUid),
        limit(30)
      )
    );
    videoJobs = vidSnap.docs
      .map((d) => {
        const data = d.data();
        const jid = String(data.jobId ?? d.id);
        const status = (data.status ?? 'queued') as VideoJobItem['status'];
        return {
          id: jid,
          job_id: jid,
          provider: (data.provider === 'wan' ? 'wan' : 'ltx') as VideoJobItem['provider'],
          space_id: String(data.spaceId ?? ''),
          mode: (data.mode === 'i2v' ? 'i2v' : 't2v') as VideoJobItem['mode'],
          prompt: String(data.prompt ?? ''),
          negative_prompt: '',
          aspect_ratio: (data.aspectRatio ?? '16:9') as VideoJobItem['aspect_ratio'],
          duration_sec: Number(data.durationSec ?? 2),
          resolution: String(data.resolution ?? '512p'),
          status,
          progress_pct: status === 'completed' ? 100 : 0,
          status_detail: status === 'completed' ? 'Synced from cloud metadata' : String(data.errorMessage ?? status),
          error_message: String(data.errorMessage ?? ''),
          alternate_provider: data.provider === 'wan' ? 'ltx' : 'wan',
          file_size_bytes: 0,
          has_video: status === 'completed',
          download_url: status === 'completed' ? `/api/video/download/${jid}` : null,
          created_at: toMillis(data.createdAt),
          updated_at: toMillis(data.updatedAt),
        } satisfies VideoJobItem;
      })
      .sort((a, b) => b.created_at - a.created_at);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, videoJobsPath);
  }

  return { memories, conversations, contentProjects, auditLogs, videoJobs };
}

export async function syncRemoteConfigToFirestore(config: RemoteAdConfig): Promise<void> {
  const path = 'appConfig/monetization';
  try {
    await setDoc(doc(db, 'appConfig', 'monetization'), {
      enabled: config.enabled,
      testMode: config.testMode,
      bannerHomeEnabled: config.bannerHomeEnabled,
      bannerChatEnabled: config.bannerChatEnabled,
      interstitialImageEnabled: config.interstitialImageEnabled,
      interstitialVideoEnabled: config.interstitialVideoEnabled,
      appOpenEnabled: config.appOpenEnabled,
      rewardedEnabled: config.rewardedEnabled,
      dailyFreeCredits: config.dailyFreeCredits,
      rewardedAdCredits: config.rewardedAdCredits,
      dailyRewardLimit: config.dailyRewardLimit,
      interstitialCooldownSec: config.interstitialCooldownSec,
      maxInterstitialsPerDay: config.maxInterstitialsPerDay,
      maintenanceMode: config.maintenanceMode,
      maintenanceMessage: clampStr(config.maintenanceMessage, 300, 'Scheduled maintenance'),
      childDirected: config.childDirected,
      underAgeOfConsent: config.underAgeOfConsent,
      maxAdContentRating: config.maxAdContentRating,
      updatedBy: clampStr(config.updatedBy, 128, 'admin'),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function pullRemoteConfigFromFirestore(): Promise<Partial<RemoteAdConfig> | null> {
  const path = 'appConfig/monetization';
  try {
    const snap = await getDoc(doc(db, 'appConfig', 'monetization'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      enabled: Boolean(d.enabled),
      testMode: Boolean(d.testMode),
      bannerHomeEnabled: Boolean(d.bannerHomeEnabled),
      bannerChatEnabled: Boolean(d.bannerChatEnabled),
      interstitialImageEnabled: Boolean(d.interstitialImageEnabled),
      interstitialVideoEnabled: Boolean(d.interstitialVideoEnabled),
      appOpenEnabled: Boolean(d.appOpenEnabled),
      rewardedEnabled: Boolean(d.rewardedEnabled),
      dailyFreeCredits: Number(d.dailyFreeCredits ?? 15),
      rewardedAdCredits: Number(d.rewardedAdCredits ?? 5),
      dailyRewardLimit: Number(d.dailyRewardLimit ?? 6),
      interstitialCooldownSec: Number(d.interstitialCooldownSec ?? 120),
      maxInterstitialsPerDay: Number(d.maxInterstitialsPerDay ?? 8),
      maintenanceMode: Boolean(d.maintenanceMode),
      maintenanceMessage: String(d.maintenanceMessage ?? ''),
      childDirected: Boolean(d.childDirected),
      underAgeOfConsent: Boolean(d.underAgeOfConsent),
      maxAdContentRating: (d.maxAdContentRating ?? 'Teen') as RemoteAdConfig['maxAdContentRating'],
      updatedBy: String(d.updatedBy ?? 'admin'),
      updatedAt: toMillis(d.updatedAt),
    };
  } catch {
    return null;
  }
}

export async function syncCreditsSnapshotToFirestore(
  uid: string,
  credits: CreditStatus
): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const path = `users/${safeUid}/monetization/credits`;
  try {
    await setDoc(doc(db, 'users', safeUid, 'monetization', 'credits'), {
      ownerId: safeUid,
      dateKey: credits.dateKey,
      dailyFreeRemaining: credits.dailyFreeRemaining,
      bonusCredits: credits.bonusCredits,
      rewardsClaimedToday: credits.rewardsClaimedToday,
      totalCreditsEarned: credits.totalCreditsEarned,
      totalCreditsSpent: credits.totalCreditsSpent,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function recordAdTelemetryToFirestore(
  uid: string,
  eventType:
    | 'banner_impression'
    | 'interstitial_impression'
    | 'app_open_impression'
    | 'rewarded_completed'
    | 'feature_usage',
  placement: string
): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const eventId = sanitizeId(`evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, 'evt');
  const path = `adMetrics/${eventId}`;
  try {
    await setDoc(doc(db, 'adMetrics', eventId), {
      ownerId: safeUid,
      eventType,
      placement: clampStr(placement, 64, 'general') || 'general',
      dateKey: new Date().toISOString().slice(0, 10),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

