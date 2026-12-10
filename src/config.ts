// config.ts
// Central runtime configuration.
//
// The original hackathon build ran against AWS Bedrock (credits provided by the
// organisers) and the Pine Labs Plural UAT sandbox. Neither is available any more,
// so the app detects which integrations are configured and falls back to
// self-contained demo implementations for the rest:
//
//   Bedrock configured?   → LLM agent chat + LLM fraud scoring
//   otherwise             → chat disabled, rule-based fraud scoring
//   Pine Labs configured? → live Plural API for agent tools
//   otherwise             → seeded in-memory payment provider

import crypto from 'crypto';

const env = process.env;

export const config = {
  port: parseInt(env.PORT ?? '3001', 10),
  isProduction: env.NODE_ENV === 'production',

  /** True when AWS credentials for Bedrock are present. */
  bedrockEnabled: Boolean(env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY),
  bedrockModelId: env.BEDROCK_MODEL_ID ?? 'anthropic.claude-3-5-sonnet-20241022-v2:0',
  awsRegion: env.AWS_REGION ?? 'ap-south-1',

  /** True when Pine Labs Plural API credentials are present. */
  pineLabsEnabled: Boolean(env.PINE_CLIENT_ID && env.PINE_CLIENT_SECRET),

  /** Shared secret used to sign/verify incoming Pine Labs webhooks (HMAC-SHA256). */
  webhookSecret: env.PINE_WEBHOOK_SECRET ?? 'demo_webhook_secret_change_me',

  /** JWT signing secret. A random one per boot is fine for the demo (tokens reset on restart). */
  jwtSecret: env.JWT_SECRET ?? crypto.randomBytes(32).toString('hex'),
  jwtTtl: env.JWT_TTL ?? '8h',

  /** Optional URL that receives outbound, HMAC-signed alert notifications. */
  notifyWebhookUrl: env.NOTIFY_WEBHOOK_URL,

  /** Shared password for the seeded demo accounts. */
  demoPassword: env.DEMO_PASSWORD ?? 'demo1234',

  frontendUrl: env.FRONTEND_URL,
};

export const DEMO_MERCHANT_ID = 'DEMO_MERCHANT';
