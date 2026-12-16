export type PricingTier = 'free_quota' | 'local_free' | 'paid';

export type ModelCapability =
  | 'chat'
  | 'coding'
  | 'reasoning'
  | 'vision'
  | 'fast'
  | 'web_search'
  | 'multilingual';

export interface MarketplaceModel {
  id: string;
  providerId: string;
  providerName: string;
  modelId: string;
  displayName: string;
  contextLimit: string;
  capabilities: ModelCapability[];
  pricingTier: PricingTier;
  isFreeEligible: boolean;
  freeTierNote: string;
  hardwareRequirement?: string;
  description: string;
}

export const MODEL_MARKETPLACE: MarketplaceModel[] = [
  {
    id: 'auto',
    providerId: 'gemini-managed',
    providerName: 'Google Gemini (Built-in)',
    modelId: 'auto',
    displayName: 'Smart Auto-Router',
    contextLimit: '1M tokens',
    capabilities: ['chat', 'coding', 'reasoning', 'vision', 'fast', 'web_search', 'multilingual'],
    pricingTier: 'free_quota',
    isFreeEligible: true,
    freeTierNote: 'Quota-limited free tier via server GEMINI_API_KEY (not unlimited).',
    description: 'Routes quick voice/device commands to Flash-Lite and deep coding/research to Gemini 4 Flash.',
  },
  {
    id: 'gemini-4-hydrogen',
    providerId: 'gemini-managed',
    providerName: 'Google Gemini (Built-in)',
    modelId: 'gemini-4-hydrogen',
    displayName: 'Gemini 4 Flash',
    contextLimit: '1M tokens',
    capabilities: ['chat', 'coding', 'reasoning', 'vision', 'web_search', 'multilingual'],
    pricingTier: 'free_quota',
    isFreeEligible: true,
    freeTierNote: 'Free-tier quota eligible in Google AI Studio; subject to RPM/RPD limits.',
    description: 'Primary balanced model for SSE streaming chat, screen OCR, Kotlin Android & web app generation.',
  },
  {
    id: 'gemini-3.5-flash-lite',
    providerId: 'gemini-managed',
    providerName: 'Google Gemini (Built-in)',
    modelId: 'gemini-3.5-flash-lite',
    displayName: 'Gemini Flash-Lite',
    contextLimit: '1M tokens',
    capabilities: ['chat', 'fast', 'multilingual'],
    pricingTier: 'free_quota',
    isFreeEligible: true,
    freeTierNote: 'Free-tier quota eligible with higher throughput for lightweight requests.',
    description: 'Ultra-low-latency model for quick answers, Hindi/Hinglish reply drafts, and fast voice commands.',
  },
  {
    id: 'ollama-local',
    providerId: 'ollama',
    providerName: 'Local Ollama (Offline)',
    modelId: 'llama3.2',
    displayName: 'Local Ollama (Offline ₹0)',
    contextLimit: '8K–128K (model dependent)',
    capabilities: ['chat', 'coding', 'reasoning', 'multilingual'],
    pricingTier: 'local_free',
    isFreeEligible: true,
    freeTierNote: '100% free & offline on your own hardware (no external API quota).',
    hardwareRequirement: 'Requires 8 GB+ RAM (3B–7B models) or 16 GB+ RAM / 8 GB VRAM for larger coding models.',
    description: 'Runs locally via http://localhost:11434 with OLLAMA_ORIGINS=* enabled.',
  },
  {
    id: 'groq-llama-3.3-70b',
    providerId: 'groq',
    providerName: 'Groq LPU',
    modelId: 'llama-3.3-70b-versatile',
    displayName: 'Llama 3.3 70B Versatile (Groq)',
    contextLimit: '128K tokens',
    capabilities: ['chat', 'coding', 'reasoning', 'fast', 'multilingual'],
    pricingTier: 'free_quota',
    isFreeEligible: true,
    freeTierNote: 'Groq offers a rate-limited free developer tier with your own API key (paid tiers remove tight RPM/TPD caps).',
    description: 'High-speed LPU inference via Groq OpenAI-compatible API.',
  },
  {
    id: 'groq-llama-3.1-8b',
    providerId: 'groq',
    providerName: 'Groq LPU',
    modelId: 'llama-3.1-8b-instant',
    displayName: 'Llama 3.1 8B Instant (Groq)',
    contextLimit: '128K tokens',
    capabilities: ['chat', 'fast'],
    pricingTier: 'free_quota',
    isFreeEligible: true,
    freeTierNote: 'Higher daily free-tier token allowance on Groq developer keys (rate-limited).',
    description: 'Sub-second responses for rapid chat and lightweight summarization.',
  },
  {
    id: 'openrouter-free',
    providerId: 'openrouter',
    providerName: 'OpenRouter Gateway',
    modelId: 'meta-llama/llama-3.3-70b-instruct:free',
    displayName: 'Llama 3.3 70B Instruct :free (OpenRouter)',
    contextLimit: '128K tokens',
    capabilities: ['chat', 'coding', 'reasoning'],
    pricingTier: 'free_quota',
    isFreeEligible: true,
    freeTierNote: 'Uses OpenRouter :free community route (daily/minute rate caps apply; not unlimited).',
    description: 'Zero-cost rate-limited OpenRouter route using your OpenRouter API key.',
  },
  {
    id: 'openrouter-deepseek-free',
    providerId: 'openrouter',
    providerName: 'OpenRouter Gateway',
    modelId: 'deepseek/deepseek-r1-0528:free',
    displayName: 'DeepSeek R1 :free (OpenRouter)',
    contextLimit: '64K tokens',
    capabilities: ['reasoning', 'coding'],
    pricingTier: 'free_quota',
    isFreeEligible: true,
    freeTierNote: 'Uses OpenRouter :free route with strict upstream rate limits.',
    description: 'Step-by-step reasoning and architecture planning on OpenRouter free tier.',
  },
  {
    id: 'custom-openai',
    providerId: 'custom-openai',
    providerName: 'Custom OpenAI-Compatible Endpoint',
    modelId: 'custom',
    displayName: 'Custom OpenAI-Compatible API',
    contextLimit: 'Endpoint defined',
    capabilities: ['chat', 'coding', 'reasoning'],
    pricingTier: 'free_quota',
    isFreeEligible: true,
    freeTierNote: 'Works with any HTTPS OpenAI-compatible provider you configure (e.g. LM Studio tunnel, Together, Fireworks, Cerebras, GitHub Models).',
    description: 'User-configured HTTPS base URL + model ID routed safely through backend SSRF-checked proxy.',
  },
  {
    id: 'openai-gpt4o',
    providerId: 'openai',
    providerName: 'OpenAI (Paid)',
    modelId: 'gpt-4o',
    displayName: 'GPT-4o (OpenAI)',
    contextLimit: '128K tokens',
    capabilities: ['chat', 'coding', 'reasoning', 'vision'],
    pricingTier: 'paid',
    isFreeEligible: false,
    freeTierNote: 'Requires a funded OpenAI billing account (blocked when Free AI Mode is ON).',
    description: 'Commercial paid frontier API via OpenAI.',
  },
  {
    id: 'deepseek-reasoner',
    providerId: 'deepseek',
    providerName: 'DeepSeek (Paid)',
    modelId: 'deepseek-chat',
    displayName: 'DeepSeek Chat / R1 (Paid)',
    contextLimit: '64K tokens',
    capabilities: ['chat', 'coding', 'reasoning'],
    pricingTier: 'paid',
    isFreeEligible: false,
    freeTierNote: 'Requires paid DeepSeek API credits (blocked when Free AI Mode is ON).',
    description: 'Commercial coding and reasoning API.',
  },
  {
    id: 'mistral-large',
    providerId: 'mistral',
    providerName: 'Mistral AI',
    modelId: 'mistral-small-latest',
    displayName: 'Mistral Small (La Plateforme)',
    contextLimit: '32K tokens',
    capabilities: ['chat', 'coding', 'multilingual'],
    pricingTier: 'free_quota',
    isFreeEligible: true,
    freeTierNote: 'Mistral Experiment tier has rate-limited free usage if enabled on your account.',
    description: 'Fast European multilingual model via Mistral API.',
  },
];

export function isModelFreeEligible(selectedModelId: string): boolean {
  if (selectedModelId === 'auto' || selectedModelId === 'ollama-local' || selectedModelId.startsWith('ollama:')) {
    return true;
  }
  const found = MODEL_MARKETPLACE.find(
    (m) => m.id === selectedModelId || m.modelId === selectedModelId
  );
  if (found) return found.isFreeEligible;
  if (selectedModelId.endsWith(':free')) return true;
  return false;
}
