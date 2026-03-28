// webhook/fraud.ts
// Analyses a Pine Labs payment event for anomalies using AWS Bedrock.
//
// Called by webhook/handler.ts every time a payment.captured or payment.failed
// event arrives. Fetches the merchant's recent transaction history from DB,
// builds a structured prompt, and asks Bedrock to return a risk score.
//
// Returns: FraudScore { risk: LOW|MEDIUM|HIGH, reason: string, flags: string[] }

import { BedrockChat } from '@langchain/community/chat_models/bedrock';
import { HumanMessage } from '@langchain/core/messages';

import { FRAUD_SCORING_PROMPT } from '../agent/prompt';
import { getRecentTransactions } from '../db/store';
import type { PineEvent, FraudScore } from '../shared/types';

// Reuse one Bedrock instance for all fraud calls
const bedrockLLM = new BedrockChat({
  model: process.env.BEDROCK_MODEL_ID ?? 'anthropic.claude-3-5-sonnet-20241022-v2:0',
  region: process.env.AWS_REGION ?? 'ap-south-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  },
  maxTokens: 256, // Fraud scores are short — no need for large token budget
  temperature: 0,  // Zero temp for deterministic, consistent JSON output
});

/**
 * Score a Pine Labs event for fraud/anomaly risk.
 *
 * @param event - The incoming Pine Labs webhook event
 * @returns FraudScore with risk level, reason, and specific flags
 */
export async function scoreFraud(event: PineEvent): Promise<FraudScore> {
  // Fetch the last 10 transactions for this merchant from our local DB
  const recentTransactions = await getRecentTransactions(event.merchant_id, 10);

  // Build the prompt by replacing placeholders
  const prompt = FRAUD_SCORING_PROMPT
    .replace('{event_json}', JSON.stringify(event.data, null, 2))
    .replace('{history_json}', JSON.stringify(recentTransactions, null, 2));

  try {
    const response = await bedrockLLM.invoke([new HumanMessage(prompt)]);
    const raw = typeof response.content === 'string'
      ? response.content
      : JSON.stringify(response.content);

    // Strip any accidental markdown fences before parsing
    const cleaned = raw
      .replace(/```json\n?/g, '')
      .replace(/```\n?/g, '')
      .trim();

    const score = JSON.parse(cleaned) as FraudScore;

    // Validate the shape — default to MEDIUM if Bedrock returns garbage
    if (!['LOW', 'MEDIUM', 'HIGH'].includes(score.risk)) {
      return { risk: 'MEDIUM', reason: 'Could not determine risk', flags: [] };
    }

    return score;
  } catch (err) {
    console.error('[fraud] Bedrock scoring error:', err);
    // Fail safe: treat scoring errors as MEDIUM so they get reviewed
    return {
      risk: 'MEDIUM',
      reason: 'Fraud scoring failed — manual review recommended',
      flags: ['scoring_error'],
    };
  }
}
