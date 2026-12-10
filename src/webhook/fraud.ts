// webhook/fraud.ts
// Fraud scoring entry point used by the webhook handler.
//
// With AWS credentials → LLM scoring via Bedrock (webhook/fraud-llm.ts, loaded lazily
// so the LangChain/Bedrock SDK is never imported in demo mode).
// Without            → deterministic rule engine (webhook/fraud-rules.ts).

import { config } from '../config';
import { getRecentTransactions } from '../db/store';
import { scoreFraudByRules } from './fraud-rules';
import { loadFraudLLM } from '../lazy';
import type { FraudScore, PineEvent } from '../shared/types';

export type ScoredBy = 'bedrock-llm' | 'rule-engine';

export async function scoreFraud(event: PineEvent): Promise<FraudScore & { scoredBy: ScoredBy }> {
  if (config.bedrockEnabled) {
    const { scoreFraudWithLLM } = await loadFraudLLM();
    return { ...(await scoreFraudWithLLM(event)), scoredBy: 'bedrock-llm' };
  }
  const history = await getRecentTransactions(event.merchant_id, 20);
  return { ...scoreFraudByRules(event, history), scoredBy: 'rule-engine' };
}
