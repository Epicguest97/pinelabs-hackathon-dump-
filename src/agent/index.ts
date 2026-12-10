// agent/index.ts
// The main agent entry point. Everything about the conversational agent lives here.
//
// Exported function: runAgent(sessionId, merchantId, userMessage) → ChatResponse
//
// Flow:
//   1. Load or create session memory for this sessionId
//   2. Load Pine Labs toolkit tools (createOrder, getOrder, cancelOrder, createRefund)
//   3. Merge with our custom tools from agent/tools.ts
//   4. Create a LangChain AgentExecutor with Bedrock as the LLM
//   5. Run the user message → get back a text response + which tools were used
//   6. Return structured ChatResponse

import { BedrockChat } from '@langchain/community/chat_models/bedrock';
import {
  PinelabsAgentToolkit,
  pinelabsEnvironment,
} from '@plural_pinelabs/agent-toolkit/langchain';
import {
  AgentExecutor,
  createOpenAIFunctionsAgent,
} from 'langchain/agents';
import { ChatPromptTemplate, MessagesPlaceholder } from '@langchain/core/prompts';
import { v4 as uuidv4 } from 'uuid';

import { SYSTEM_PROMPT } from './prompt';
import { customTools } from './tools';
import { getOrCreateMemory } from './memory';
import type { ChatResponse } from '../shared/types';
import { hasPermission, type Role, type Permission } from '../auth/rbac';

// Tools that move money or change order state are only offered to roles allowed to use them,
// so the LLM can't be talked into calling them on behalf of a read-only user.
const TOOL_PERMISSIONS: Record<string, Permission> = {
  createRefund: 'refunds:create',
  cancelOrder: 'orders:cancel',
  createOrder: 'orders:cancel',
};

// Initialise the Pine Labs toolkit once (it manages its own auth token refresh)
const pinelabs = new PinelabsAgentToolkit(
  process.env.PINE_ENV === 'PRODUCTION'
    ? pinelabsEnvironment.PRODUCTION
    : pinelabsEnvironment.UAT,
  process.env.PINE_CLIENT_ID!,
  process.env.PINE_CLIENT_SECRET!
);

// All tools available to the agent: Pine Labs built-ins + our custom tools
const allTools = [...pinelabs.getTools(), ...customTools];

/**
 * Run one turn of the conversational agent.
 *
 * @param sessionId  - Identifies the browser session (use a UUID stored in frontend)
 * @param merchantId - The Pine Labs merchant ID (for scoping DB queries)
 * @param userMessage - The raw text the merchant typed
 * @param role       - Caller's RBAC role; mutating tools are withheld from roles without permission
 * @returns ChatResponse with the agent's reply and metadata
 */
export async function runAgent(
  sessionId: string,
  merchantId: string,
  userMessage: string,
  role: Role = 'viewer'
): Promise<ChatResponse> {
  const startTime = Date.now();

  // 1. Get this session's memory
  const memory = getOrCreateMemory(sessionId);
  const tools = allTools.filter((t) => !TOOL_PERMISSIONS[t.name] || hasPermission(role, TOOL_PERMISSIONS[t.name]));

  // 2. Build the Bedrock LLM
  const llm = new BedrockChat({
    model: process.env.BEDROCK_MODEL_ID ?? 'anthropic.claude-3-5-sonnet-20241022-v2:0',
    region: process.env.AWS_REGION ?? 'ap-south-1',
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
    },
    maxTokens: 1024,
    temperature: 0.1, // Low temp for consistent, predictable tool use
  });

  // 3. Build the prompt template
  // chat_history is populated from memory; agent_scratchpad holds tool call traces
  const prompt = ChatPromptTemplate.fromMessages([
    ['system', SYSTEM_PROMPT + `\n\nMerchant ID: ${merchantId}`],
    new MessagesPlaceholder('chat_history'),
    ['human', '{input}'],
    new MessagesPlaceholder('agent_scratchpad'),
  ]);

  // 4. Create the agent
  const agent = await createOpenAIFunctionsAgent({ llm, tools, prompt });

  // 5. Create the executor with memory
  const executor = new AgentExecutor({
    agent,
    tools,
    memory,
    maxIterations: 5, // Prevent infinite tool-calling loops
    returnIntermediateSteps: true, // Lets us report which tools were used
    verbose: process.env.NODE_ENV === 'development',
  });

  // 6. Run the agent
  const result = await executor.invoke({ input: userMessage });

  // Extract which tools the agent called in this turn
  const toolsUsed: string[] = (result.intermediateSteps ?? [])
    .map((step: { action: { tool: string } }) => step.action.tool)
    .filter((t: string, i: number, arr: string[]) => arr.indexOf(t) === i); // dedupe

  return {
    sessionId,
    reply: result.output as string,
    toolsUsed,
    durationMs: Date.now() - startTime,
  };
}
