import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { createApp } from '@/app.js';
import { db, createSqlClient, closeDb } from '@/db/client.js';
import { createRedisClient, closeRedis } from '@/platform/redis.js';
import * as schema from '@/db/schema/index.js';
import { setupTestDatabase, resetTestDatabase } from '../helpers/db.js';
import { seedSuperadmin } from '@/modules/auth/index.js';
import { FakeWalletClient, setWalletClientForTesting } from '@/modules/wallet/index.js';
import {
  BaileysMessagingProvider,
  createMessagingProvider,
  messagingProvider,
  MemoryMessagingProvider,
  messageLogsRepository,
  type MessagingProvider,
} from '@/modules/messaging/index.js';
import {
  CampaignSendingWorker,
  campaignSendingWorker,
  campaignsRepository,
  campaignsService,
} from '@/modules/campaigns/index.js';
import type postgres from 'postgres';
import type { Redis } from 'ioredis';

describe('Phase 8 Integration Test Suite - Messaging & Campaigns', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ?? 'postgres://app_test:app_test@localhost:5433/tany_test';
  const testRedisUrl = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380';

  let sql: postgres.Sql;
  let redis: Redis;
  const fakeWalletClient = new FakeWalletClient();
  const app = createApp();

  function extractCookies(res: { headers: Record<string, unknown> }): string {
    const header = res.headers['set-cookie'];
    if (Array.isArray(header)) {
      return header.map((c) => String(c).split(';')[0]).join('; ');
    }
    if (typeof header === 'string') {
      return header.split(';')[0];
    }
    return '';
  }

  let superadminCookie: string;
  let ownerCookieA: string;
  let ownerCookieB: string;
  let employeeCookieA: string;

  let shopABusinessId: string;
  let branchAId: string;
  let programASlug: string;

  let card1PublicId: string; // Cust 1: consents, then opts out, then opts back in, NO wallet card
  let card2PublicId: string; // Cust 2: consents + saves Google Wallet pass
  let card3PublicId: string; // Cust 3: NO marketing consent

  let limitedPlanId: string;
  let upgradedPlanId: string;
  let campaignId: string;

  beforeAll(async () => {
    sql = createSqlClient(testDbUrl);
    redis = createRedisClient(testRedisUrl);

    await setupTestDatabase(testDbUrl);
    await resetTestDatabase(sql);
    await redis.flushdb();

    fakeWalletClient.clear();
    setWalletClientForTesting(fakeWalletClient);

    // 1. Seed superadmin and sign in
    await seedSuperadmin({
      db,
      email: 'superadmin@tany.eg',
      password: 'SuperAdminPassword123!',
      name: 'Superadmin',
    });

    const superLogin = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'superadmin@tany.eg', password: 'SuperAdminPassword123!' });
    superadminCookie = extractCookies(superLogin);

    // 2. Register Shop A & Shop B
    const regA = await request(app).post('/api/v1/auth/register-business').send({
      businessName: 'Cairo Mocha Hub',
      ownerName: 'Omar Shop A',
      email: 'omar.a@tany.eg',
      password: 'Password123!',
    });
    expect(regA.status).toBe(201);
    shopABusinessId = regA.body.data.business.id;

    const loginA = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'omar.a@tany.eg', password: 'Password123!' });
    ownerCookieA = extractCookies(loginA);

    const regB = await request(app).post('/api/v1/auth/register-business').send({
      businessName: 'Alexandria Tea House',
      ownerName: 'Nour Shop B',
      email: 'nour.b@tany.eg',
      password: 'Password123!',
    });
    expect(regB.status).toBe(201);

    const loginB = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'nour.b@tany.eg', password: 'Password123!' });
    ownerCookieB = extractCookies(loginB);

    // 3. Create Branch A, Employee A, and Loyalty Program A
    const branchRes = await request(app).post('/api/v1/branches').set('Cookie', ownerCookieA).send({
      name: 'Zamalek Branch',
      address: '10 Brazil St, Zamalek',
    });
    expect(branchRes.status).toBe(201);
    branchAId = branchRes.body.data.id;

    const empRes = await request(app)
      .post('/api/v1/staff')
      .set('Cookie', ownerCookieA)
      .send({
        name: 'Karim Cashier',
        email: 'karim.cashier@tany.eg',
        password: 'EmployeePass123!',
        role: 'employee',
        branchIds: [branchAId],
      });
    expect(empRes.status).toBe(201);

    const empLogin = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: 'karim.cashier@tany.eg', password: 'EmployeePass123!' });
    employeeCookieA = extractCookies(empLogin);

    const progRes = await request(app).post('/api/v1/programs').set('Cookie', ownerCookieA).send({
      name: 'Coffee Stamp Club',
      slug: 'cairo-mocha-club',
      stampsRequired: 5,
      rewardText: 'Free Espresso',
    });
    expect(progRes.status).toBe(201);
    programASlug = progRes.body.data.slug;
    const progId = progRes.body.data.id;

    const pubProg = await request(app)
      .post(`/api/v1/programs/${progId}/publish`)
      .set('Cookie', ownerCookieA);
    expect(pubProg.status).toBe(200);

    // 4. Public Join: 3 customers with different consent and wallet states
    const join1 = await request(app).post(`/api/v1/public/join/${programASlug}`).send({
      name: 'Customer One',
      phone: '01011111111',
      marketingConsent: true,
    });
    expect(join1.status).toBe(201);
    card1PublicId = join1.body.data.card.publicId;

    const join2 = await request(app).post(`/api/v1/public/join/${programASlug}`).send({
      name: 'Customer Two',
      phone: '01022222222',
      marketingConsent: true,
    });
    expect(join2.status).toBe(201);
    card2PublicId = join2.body.data.card.publicId;

    // Customer Two saves Google Wallet Pass
    const walletRes = await request(app).get(`/api/v1/public/cards/${card2PublicId}/google-wallet`);
    expect(walletRes.status).toBe(200);
    expect(walletRes.body.data.saveUrl).toContain('pay.google.com/gp/v/save');

    const join3 = await request(app).post(`/api/v1/public/join/${programASlug}`).send({
      name: 'Customer Three',
      phone: '01033333333',
      marketingConsent: false,
    });
    expect(join3.status).toBe(201);
    card3PublicId = join3.body.data.card.publicId;
  });

  afterAll(async () => {
    campaignSendingWorker.clearTimers();
    if (sql) {
      await sql.end({ timeout: 5 });
    }
    if (redis && redis.status !== 'end') {
      await redis.quit();
    }
    await closeDb();
    await closeRedis();
  });

  it('1. Only targets customers with marketing consent; opt-out immediately excludes them', async () => {
    const createRes = await request(app)
      .post('/api/v1/campaigns')
      .set('Cookie', ownerCookieA)
      .send({
        name: 'Promo Wave 1',
        message: 'Hello {{name}}, enjoy 20% off today!',
        channel: 'whatsapp',
        segmentType: 'all',
      });
    expect(createRes.status).toBe(201);
    campaignId = createRes.body.data.id;

    // Initial preview: Customer One & Customer Two only (Customer Three opted out at join)
    const preview1 = await request(app)
      .get(`/api/v1/campaigns/${campaignId}/preview`)
      .set('Cookie', ownerCookieA);
    expect(preview1.status).toBe(200);
    expect(preview1.body.data.totalCount).toBe(2);
    const phones1 = preview1.body.data.sample.map((s: { phone: string }) => s.phone);
    expect(phones1).toEqual(expect.arrayContaining(['+201011111111', '+201022222222']));
    expect(phones1).not.toContain('+201033333333');

    // Customer One opts out via public card link
    const optOutRes = await request(app)
      .patch(`/api/v1/public/cards/${card1PublicId}/consent`)
      .send({ marketingConsent: false });
    expect(optOutRes.status).toBe(200);
    expect(optOutRes.body.data.marketingConsent).toBe(false);

    // Preview immediately drops Customer One
    const preview2 = await request(app)
      .get(`/api/v1/campaigns/${campaignId}/preview`)
      .set('Cookie', ownerCookieA);
    expect(preview2.status).toBe(200);
    expect(preview2.body.data.totalCount).toBe(1);
    expect(preview2.body.data.sample[0].phone).toBe('+201022222222');

    // Unverified re-opt-in MUST be rejected with 400 (SEC-04)
    await request(app)
      .patch(`/api/v1/public/cards/${card1PublicId}/consent`)
      .send({ marketingConsent: true })
      .expect(400);

    // Send OTP with purpose 'consent', verify, and opt back in
    if (messagingProvider instanceof MemoryMessagingProvider) {
      messagingProvider.clear();
    }
    await request(app)
      .post('/api/v1/public/otp/send')
      .send({ phone: '+201011111111', purpose: 'consent' })
      .expect(200);

    const otpMsg = (messagingProvider as MemoryMessagingProvider).sentMessages.at(-1)?.renderedBody;
    const otpCode = otpMsg?.match(/\b(\d{6})\b/)?.[1];
    expect(otpCode).toBeTruthy();

    const verifyRes = await request(app)
      .post('/api/v1/public/otp/verify')
      .send({ phone: '+201011111111', code: otpCode, purpose: 'consent' })
      .expect(200);

    // Customer One opts back in with verified proof for subsequent quota test
    const optInRes = await request(app)
      .patch(`/api/v1/public/cards/${card1PublicId}/consent`)
      .send({
        marketingConsent: true,
        verificationToken: verifyRes.body.data.verificationToken,
      });
    expect(optInRes.status).toBe(200);

    // Verify consent_history audit trail recorded all transitions
    const historyRows = await db
      .select()
      .from(schema.consentHistory)
      .where(eq(schema.consentHistory.businessId, shopABusinessId));
    expect(historyRows.length).toBeGreaterThanOrEqual(5);
    expect(card3PublicId).toBeTruthy();
  });

  it('2. Blocks send when monthly quota is exceeded and lifts block after plan upgrade', async () => {
    // Superadmin creates restricted plan (maxMonthlyMessages: 1) & higher plan (maxMonthlyMessages: 100)
    const limitedPlanRes = await request(app)
      .post('/api/v1/admin/plans')
      .set('Cookie', superadminCookie)
      .send({
        name: 'Micro Promo',
        slug: 'micro-promo-test',
        priceEgp: 100,
        limits: {
          maxBranches: 5,
          maxStaff: 10,
          maxPrograms: 5,
          maxMonthlyMessages: 1,
          features: { analytics: true },
        },
      });
    expect(limitedPlanRes.status).toBe(201);
    limitedPlanId = limitedPlanRes.body.data.id;

    const upgradedPlanRes = await request(app)
      .post('/api/v1/admin/plans')
      .set('Cookie', superadminCookie)
      .send({
        name: 'Pro Promo',
        slug: 'pro-promo-test',
        priceEgp: 999,
        limits: {
          maxBranches: 5,
          maxStaff: 10,
          maxPrograms: 5,
          maxMonthlyMessages: 100,
          features: { analytics: true },
        },
      });
    expect(upgradedPlanRes.status).toBe(201);
    upgradedPlanId = upgradedPlanRes.body.data.id;

    // Assign limited plan (1 message quota) to Shop A
    const assignLimited = await request(app)
      .post(`/api/v1/admin/businesses/${shopABusinessId}/subscription`)
      .set('Cookie', superadminCookie)
      .send({
        planId: limitedPlanId,
        paymentMethod: 'instapay',
        paymentReference: 'IPN-QUOTA-TEST-1',
      });
    expect(assignLimited.status).toBe(200);

    // Sending to 2 consenting recipients exceeds quota (1) -> 403 PLAN_LIMIT_EXCEEDED
    const blockedSend = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/send`)
      .set('Cookie', ownerCookieA);
    expect(blockedSend.status).toBe(403);
    expect(blockedSend.body.error.code).toBe('PLAN_LIMIT_EXCEEDED');

    // Upgrade Shop A plan to Pro Promo (quota 100)
    const assignUpgrade = await request(app)
      .post(`/api/v1/admin/businesses/${shopABusinessId}/subscription`)
      .set('Cookie', superadminCookie)
      .send({
        planId: upgradedPlanId,
        paymentMethod: 'instapay',
        paymentReference: 'IPN-QUOTA-UPGRADE-2',
      });
    expect(assignUpgrade.status).toBe(200);

    // Re-trigger send -> succeeds with 202 Accepted
    const allowedSend = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/send`)
      .set('Cookie', ownerCookieA);
    expect(allowedSend.status).toBe(202);
    expect(allowedSend.body.data.status).toBe('sending');
    expect(allowedSend.body.data.totalRecipients).toBe(2);

    // Wait for in-process background worker to finish inserting and processing sends
    let sendsLog = await request(app)
      .get(`/api/v1/campaigns/${campaignId}/sends`)
      .set('Cookie', ownerCookieA);
    for (
      let i = 0;
      i < 30 && (!Array.isArray(sendsLog.body.data) || sendsLog.body.data.length < 2);
      i++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      sendsLog = await request(app)
        .get(`/api/v1/campaigns/${campaignId}/sends`)
        .set('Cookie', ownerCookieA);
    }
    expect(sendsLog.status).toBe(200);
    expect(sendsLog.body.data).toHaveLength(2);
  });

  it('3. Retries transient failures then logs, with zero duplicate deliveries after retry', async () => {
    const createRes = await request(app)
      .post('/api/v1/campaigns')
      .set('Cookie', ownerCookieA)
      .send({
        name: 'Retry Idempotency Wave',
        message: 'Come back {{name}}!',
        channel: 'whatsapp',
        segmentType: 'all',
      });
    expect(createRes.status).toBe(201);
    const retryCampaignId = createRes.body.data.id;

    // Seed pending send rows manually via worker trigger without timer race
    const preview = await request(app)
      .get(`/api/v1/campaigns/${retryCampaignId}/preview`)
      .set('Cookie', ownerCookieA);
    expect(preview.body.data.totalCount).toBe(2);

    await campaignsRepository.createPendingSends(
      preview.body.data.sample.map((r: { customerId: string; phone: string }, idx: number) => ({
        id: `snd_retry_${idx}_${Date.now()}`,
        businessId: shopABusinessId,
        campaignId: retryCampaignId,
        customerId: r.customerId,
        phone: r.phone,
        channel: 'whatsapp' as const,
        status: 'pending' as const,
      })),
    );
    await campaignsRepository.update(shopABusinessId, retryCampaignId, {
      status: 'sending',
      totalRecipients: 2,
    });

    const deliveredPhones: string[] = [];
    let failOnce = true;

    const flakyProvider: MessagingProvider = {
      name: 'memory',
      send: vi.fn(async (opts) => {
        if (opts.to === '+201011111111' && failOnce) {
          failOnce = false;
          throw new Error('Transient WhatsApp gateway error');
        }
        deliveredPhones.push(opts.to);
        return {
          success: true,
          messageId: `msg_${opts.to}`,
          provider: 'memory',
          recipient: opts.to,
          externalId: `ext_${opts.to}`,
        };
      }),
    };

    const customWorker = new CampaignSendingWorker({
      messagingProvider: flakyProvider,
      maxAttempts: 3,
      backoffMs: 10,
      rateLimitDelayMs: 0,
    });

    // 1st run: retries transient error on +201011111111 and delivers once per recipient
    const firstResult = await customWorker.processCampaign(shopABusinessId, retryCampaignId);
    expect(firstResult.sent).toBe(2);
    expect(firstResult.failed).toBe(0);
    expect(deliveredPhones.sort()).toEqual(['+201011111111', '+201022222222']);

    // 2nd run: zero duplicate deliveries
    const secondResult = await customWorker.processCampaign(shopABusinessId, retryCampaignId);
    expect(secondResult.processed).toBe(0);
    expect(deliveredPhones).toHaveLength(2);
  });

  it('4. Refuses to start Baileys provider when NODE_ENV=production', () => {
    expect(() =>
      createMessagingProvider({
        env: 'production',
        provider: 'baileys',
      }),
    ).toThrow(/strictly prohibited in production/i);

    expect(() => new BaileysMessagingProvider({ env: 'production' })).toThrow(
      /strictly prohibited in production/i,
    );
  });

  it('5. Pushes wallet messages to FakeWalletClient only for eligible customers with saved passes', async () => {
    fakeWalletClient.clear();

    const walletCampaignRes = await request(app)
      .post('/api/v1/campaigns')
      .set('Cookie', ownerCookieA)
      .send({
        name: 'Wallet Double Stamps',
        message: 'Hi {{name}}, double stamps this Friday!',
        channel: 'wallet',
        segmentType: 'all',
      });
    expect(walletCampaignRes.status).toBe(201);
    const walletCampaignId = walletCampaignRes.body.data.id;

    // Schedule -> verify scheduled -> send
    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    const schedRes = await request(app)
      .post(`/api/v1/campaigns/${walletCampaignId}/schedule`)
      .set('Cookie', ownerCookieA)
      .send({ scheduledAt: futureIso });
    expect(schedRes.status).toBe(200);
    expect(schedRes.body.data.status).toBe('scheduled');

    const sendRes = await request(app)
      .post(`/api/v1/campaigns/${walletCampaignId}/send`)
      .set('Cookie', ownerCookieA);
    expect(sendRes.status).toBe(202);

    // Wait for background worker completion
    let sendsRes = await request(app)
      .get(`/api/v1/campaigns/${walletCampaignId}/sends`)
      .set('Cookie', ownerCookieA);
    for (let i = 0; i < 30; i++) {
      const allDone =
        Array.isArray(sendsRes.body.data) &&
        sendsRes.body.data.length === 2 &&
        sendsRes.body.data.every(
          (s: { status: string }) => s.status === 'sent' || s.status === 'failed',
        );
      if (allDone) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
      sendsRes = await request(app)
        .get(`/api/v1/campaigns/${walletCampaignId}/sends`)
        .set('Cookie', ownerCookieA);
    }

    // Only Customer Two had a saved Google Wallet card!
    const pushedMessages = fakeWalletClient.getAllMessages();
    expect(pushedMessages).toHaveLength(1);
    expect(pushedMessages[0]?.message.header).toBe('Wallet Double Stamps');
    expect(pushedMessages[0]?.message.body).toBe('Hi Customer Two, double stamps this Friday!');

    // Verify send logs: Customer Two = sent, Customer One = failed (no saved pass)
    expect(sendsRes.status).toBe(200);
    expect(sendsRes.body.data).toHaveLength(2);

    const cust2Send = sendsRes.body.data.find(
      (s: { phone: string }) => s.phone === '+201022222222',
    );
    const cust1Send = sendsRes.body.data.find(
      (s: { phone: string }) => s.phone === '+201011111111',
    );
    expect(cust2Send.status).toBe('sent');
    expect(cust1Send.status).toBe('failed');
    expect(cust1Send.errorMessage).toContain('no saved Google Wallet card');
  });

  it('6. Enforces cross-tenant isolation and owner/manager role guards', async () => {
    // Shop B cannot view, update, schedule, cancel, preview, send, or delete Shop A's campaign
    const getB = await request(app)
      .get(`/api/v1/campaigns/${campaignId}`)
      .set('Cookie', ownerCookieB);
    expect(getB.status).toBe(404);

    const previewB = await request(app)
      .get(`/api/v1/campaigns/${campaignId}/preview`)
      .set('Cookie', ownerCookieB);
    expect(previewB.status).toBe(404);

    const sendB = await request(app)
      .post(`/api/v1/campaigns/${campaignId}/send`)
      .set('Cookie', ownerCookieB);
    expect(sendB.status).toBe(404);

    const sendsB = await request(app)
      .get(`/api/v1/campaigns/${campaignId}/sends`)
      .set('Cookie', ownerCookieB);
    expect(sendsB.status).toBe(404);

    // Employee in Shop A cannot list or create campaigns (403 Forbidden)
    const empList = await request(app).get('/api/v1/campaigns').set('Cookie', employeeCookieA);
    expect(empList.status).toBe(403);

    const empCreate = await request(app)
      .post('/api/v1/campaigns')
      .set('Cookie', employeeCookieA)
      .send({
        name: 'Unauthorized Campaign',
        message: 'Should fail',
      });
    expect(empCreate.status).toBe(403);
  });

  it('7. Serializes concurrent webhooks with FOR UPDATE and enforces monotonic message_logs state (SEC-07)', async () => {
    const extId = 'wamid_sec07_integration_1';
    const [ownerMember] = await db
      .select({ userId: schema.member.userId })
      .from(schema.member)
      .where(eq(schema.member.organizationId, shopABusinessId))
      .limit(1);

    const [camp] = await db
      .insert(schema.campaigns)
      .values({
        id: 'cmp_sec07_1',
        businessId: shopABusinessId,
        name: 'SEC-07 Monotonic Test',
        message: 'Test {{name}}',
        channel: 'whatsapp',
        segmentType: 'all',
        segmentConfig: {},
        status: 'sending',
        totalRecipients: 1,
        successfulSends: 0,
        failedSends: 0,
        createdBy: ownerMember.userId,
      })
      .returning();

    const [cust1] = await db
      .select()
      .from(schema.customers)
      .where(eq(schema.customers.businessId, shopABusinessId))
      .limit(1);

    await db.insert(schema.campaignSends).values({
      id: 'snd_sec07_1',
      businessId: shopABusinessId,
      campaignId: camp.id,
      customerId: cust1.id,
      phone: cust1.phone,
      channel: 'whatsapp',
      status: 'sending',
      externalId: extId,
    });

    await db.insert(schema.messageLogs).values({
      id: 'mlg_sec07_1',
      businessId: shopABusinessId,
      campaignId: camp.id,
      customerId: cust1.id,
      recipient: cust1.phone,
      channel: 'whatsapp',
      provider: 'cloudapi',
      status: 'sent',
      externalId: extId,
    });

    // Fire concurrent sent + failed webhooks and an out-of-order delayed sent webhook
    await Promise.all([
      campaignsRepository.transitionSendStatus({ externalId: extId, toStatus: 'sent' }),
      campaignsRepository.transitionSendStatus({
        externalId: extId,
        toStatus: 'failed',
        errorMessage: 'Blocked by recipient',
      }),
    ]);

    await messageLogsRepository.updateStatusByExternalId(extId, 'failed');
    await messageLogsRepository.updateStatusByExternalId(extId, 'sent');

    const [finalSend] = await db
      .select()
      .from(schema.campaignSends)
      .where(eq(schema.campaignSends.id, 'snd_sec07_1'));
    expect(finalSend.status).toBe('failed');

    const [finalCamp] = await db
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, camp.id));
    expect(finalCamp.successfulSends).toBe(0);
    expect(finalCamp.failedSends).toBe(1);

    const [finalLog] = await db
      .select()
      .from(schema.messageLogs)
      .where(eq(schema.messageLogs.id, 'mlg_sec07_1'));
    expect(finalLog.status).toBe('failed');
  });

  it('8. Two independent CampaignSendingWorkers process a shared campaign concurrently with zero duplicate sends (SEC-06)', async () => {
    const [ownerMember] = await db
      .select({ userId: schema.member.userId })
      .from(schema.member)
      .where(eq(schema.member.organizationId, shopABusinessId))
      .limit(1);

    const customers = await db
      .select()
      .from(schema.customers)
      .where(eq(schema.customers.businessId, shopABusinessId));

    const eligible = customers.filter((c) => c.marketingConsent && !c.deletedAt);
    expect(eligible.length).toBeGreaterThanOrEqual(2);

    const [concurrentCamp] = await db
      .insert(schema.campaigns)
      .values({
        id: 'cmp_sec06_two_workers',
        businessId: shopABusinessId,
        name: 'SEC-06 Two Workers Race',
        message: 'Hi {{name}}, concurrent check!',
        channel: 'whatsapp',
        segmentType: 'all',
        segmentConfig: {},
        status: 'sending',
        totalRecipients: eligible.length,
        successfulSends: 0,
        failedSends: 0,
        createdBy: ownerMember.userId,
      })
      .returning();

    await db.insert(schema.campaignSends).values(
      eligible.map((cust, idx) => ({
        id: `snd_sec06_race_${idx}`,
        businessId: shopABusinessId,
        campaignId: concurrentCamp.id,
        customerId: cust.id,
        phone: cust.phone,
        channel: 'whatsapp' as const,
        status: 'pending' as const,
      })),
    );

    const dispatchedPhones: string[] = [];
    const countingProvider: MessagingProvider = {
      name: 'cloudapi',
      send: async (opts) => {
        dispatchedPhones.push(opts.to);
        await new Promise((resolve) => setTimeout(resolve, 15));
        return {
          success: true,
          status: 'sent',
          messageId: `msg_race_${opts.to}`,
          externalId: `wamid_race_${opts.to}`,
          provider: 'cloudapi',
          recipient: opts.to,
        };
      },
    };

    const quotaOk = {
      checkMessageQuota: async () => ({ limit: 1000, used: 0, remaining: 1000 }),
    };

    const workerA = new CampaignSendingWorker({
      messagingProvider: countingProvider,
      quotaChecker: quotaOk,
      rateLimitDelayMs: 0,
      leaseHeartbeatMs: 25,
    });
    const workerB = new CampaignSendingWorker({
      messagingProvider: countingProvider,
      quotaChecker: quotaOk,
      rateLimitDelayMs: 0,
      leaseHeartbeatMs: 25,
    });

    await Promise.all([
      workerA.processCampaign(shopABusinessId, concurrentCamp.id),
      workerB.processCampaign(shopABusinessId, concurrentCamp.id),
    ]);

    // Every consenting recipient must be dispatched strictly once across both workers
    expect(dispatchedPhones).toHaveLength(eligible.length);
    expect(new Set(dispatchedPhones).size).toBe(eligible.length);

    const [updatedCamp] = await db
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, concurrentCamp.id));
    expect(updatedCamp.status).toBe('completed');
    expect(updatedCamp.successfulSends).toBe(eligible.length);
    expect(updatedCamp.failedSends).toBe(0);
  });

  it('9. Two-worker Postgres race aborts old stalled worker when lease is reclaimed and preserves exact counters (SEC-06)', async () => {
    const [ownerMember] = await db
      .select({ userId: schema.member.userId })
      .from(schema.member)
      .where(eq(schema.member.organizationId, shopABusinessId))
      .limit(1);

    const [cust1] = await db
      .select()
      .from(schema.customers)
      .where(eq(schema.customers.businessId, shopABusinessId))
      .limit(1);

    const [lostCamp] = await db
      .insert(schema.campaigns)
      .values({
        id: 'cmp_sec06_lost_owner',
        businessId: shopABusinessId,
        name: 'SEC-06 Lost Ownership Race',
        message: 'Hi {{name}}, takeover check',
        channel: 'whatsapp',
        segmentType: 'all',
        segmentConfig: {},
        status: 'sending',
        totalRecipients: 1,
        successfulSends: 0,
        failedSends: 0,
        createdBy: ownerMember.userId,
      })
      .returning();

    await db.insert(schema.campaignSends).values({
      id: 'snd_sec06_lost_owner',
      businessId: shopABusinessId,
      campaignId: lostCamp.id,
      customerId: cust1.id,
      phone: cust1.phone,
      channel: 'whatsapp',
      status: 'pending',
    });

    let signalWorkerAStarted!: () => void;
    const workerAStarted = new Promise<void>((resolve) => {
      signalWorkerAStarted = resolve;
    });

    let workerASignal: AbortSignal | undefined;
    let workerACalls = 0;

    const slowProviderA: MessagingProvider = {
      name: 'cloudapi',
      send: (opts) =>
        new Promise((resolve) => {
          workerACalls += 1;
          workerASignal = opts.signal;
          signalWorkerAStarted();

          const fallback = setTimeout(() => {
            resolve({
              success: true,
              status: 'sent',
              messageId: 'msg_worker_a_fallback',
              provider: 'cloudapi',
              recipient: opts.to,
            });
          }, 3000);
          fallback.unref?.();

          opts.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(fallback);
            },
            { once: true },
          );
        }),
    };

    let workerBCalls = 0;
    const providerB: MessagingProvider = {
      name: 'cloudapi',
      send: async (opts) => {
        workerBCalls += 1;
        return {
          success: true,
          status: 'sent',
          messageId: 'msg_worker_b_winner',
          externalId: 'wamid_worker_b_winner',
          provider: 'cloudapi',
          recipient: opts.to,
        };
      },
    };

    const quotaOk = {
      checkMessageQuota: async () => ({ limit: 1000, used: 0, remaining: 1000 }),
    };

    // Gate Worker A's heartbeat renewal so Worker B can reclaim deterministically without timer race,
    // while still executing real PostgreSQL campaignsRepository.renewSendLease().
    let releaseHeartbeat!: () => void;
    const heartbeatGate = new Promise<void>((resolve) => {
      releaseHeartbeat = resolve;
    });
    let workerARenewCalls = 0;
    const gatedRepoA = Object.create(campaignsRepository) as typeof campaignsRepository;
    gatedRepoA.renewSendLease = async (bizId, sendId, token, expiresAt) => {
      workerARenewCalls += 1;
      if (workerARenewCalls >= 2) {
        await heartbeatGate;
      }
      return campaignsRepository.renewSendLease(bizId, sendId, token, expiresAt);
    };

    const workerA = new CampaignSendingWorker({
      repository: gatedRepoA,
      messagingProvider: slowProviderA,
      quotaChecker: quotaOk,
      rateLimitDelayMs: 0,
      leaseHeartbeatMs: 20,
      backoffMs: 10,
      maxAttempts: 3,
    });

    const workerB = new CampaignSendingWorker({
      messagingProvider: providerB,
      quotaChecker: quotaOk,
      rateLimitDelayMs: 0,
      leaseHeartbeatMs: 100,
    });

    // Worker A claims snd_sec06_lost_owner and enters slowProviderA.send
    const workerAPromise = workerA.processCampaign(shopABusinessId, lostCamp.id);
    try {
      await workerAStarted;

      // Force lease expiration in real PostgreSQL and let Worker B reclaim & complete it
      await db
        .update(schema.campaignSends)
        .set({ leaseExpiresAt: new Date(Date.now() - 60_000) })
        .where(eq(schema.campaignSends.id, 'snd_sec06_lost_owner'));

      const resB = await workerB.processCampaign(shopABusinessId, lostCamp.id);
      expect(resB.sent).toBe(1);
      expect(workerBCalls).toBe(1);

      // Let Worker A's heartbeat execute against real PostgreSQL -> renewSendLease returns false
      releaseHeartbeat();
      const resA = await workerAPromise;
      expect(workerASignal?.aborted).toBe(true);
      expect(workerACalls).toBe(1);
      expect(resA.skippedIdempotent).toBe(1);
      expect(resA.sent).toBe(0);
      expect(resA.failed).toBe(0);
    } finally {
      releaseHeartbeat();
      await workerAPromise.catch(() => {});
    }

    const [finalSend] = await db
      .select()
      .from(schema.campaignSends)
      .where(eq(schema.campaignSends.id, 'snd_sec06_lost_owner'));
    expect(finalSend.status).toBe('sent');

    const [finalCamp] = await db
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, lostCamp.id));
    expect(finalCamp.status).toBe('completed');
    expect(finalCamp.successfulSends).toBe(1);
    expect(finalCamp.failedSends).toBe(0);

    const logs = await db
      .select()
      .from(schema.messageLogs)
      .where(eq(schema.messageLogs.campaignId, lostCamp.id));
    expect(logs).toHaveLength(1);
    expect(logs[0]?.externalId).toBe('wamid_worker_b_winner');
  });

  it('10. reconcileStrandedCampaigns heals skewed campaign aggregate counters against real PostgreSQL (SEC-06 / P2)', async () => {
    // Deliberately skew campaign status and counters relative to cmp_sec06_lost_owner's single 'sent' row
    await db
      .update(schema.campaigns)
      .set({
        status: 'sending',
        successfulSends: 99,
        failedSends: 42,
      })
      .where(eq(schema.campaigns.id, 'cmp_sec06_lost_owner'));

    const reconciledCount = await campaignsService.reconcileStrandedCampaigns();
    expect(reconciledCount).toBeGreaterThanOrEqual(1);

    const [healed] = await db
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, 'cmp_sec06_lost_owner'));
    expect(healed.status).toBe('completed');
    expect(healed.successfulSends).toBe(1);
    expect(healed.failedSends).toBe(0);
  });
});
