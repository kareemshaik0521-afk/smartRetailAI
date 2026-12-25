import { GoogleGenAI, Type } from '@google/genai';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Check your Settings > Secrets panel.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes('429') || msg.includes('503') || msg.includes('UNAVAILABLE');
      if (!isTransient || attempt === retries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
    }
  }
  throw lastError;
}

export interface ExecutiveBriefingInput {
  dataSourceMode: string;
  totalProducts: number;
  totalCustomers: number;
  totalInventoryUnits: number;
  totalRevenue: number;
  totalGrossProfit: number;
  lowStockCount: number;
  excessStockCount: number;
  segments: Array<{ name: string; customerCount: number; avgMonetary: number }>;
  topShortageItems: Array<{ name: string; stock: number; predicted30d: number }>;
  topExcessItems: Array<{ name: string; stock: number; predicted30d: number }>;
  topRecommendations: Array<{
    productName: string;
    targetSegment: string;
    discountPct: number;
    expectedProfit: number;
    score: number;
  }>;
}

export interface ExecutiveBriefingOutput {
  headline: string;
  executiveSummary: string;
  priorityActions: Array<{
    title: string;
    rationale: string;
    impactArea: string;
  }>;
  riskWatch: string;
  generatedAt: string;
  model: string;
}

export async function generateExecutiveRetailBriefing(
  input: ExecutiveBriefingInput
): Promise<ExecutiveBriefingOutput> {
  const ai = getGeminiClient();
  const model = 'gemini-4-hydrogen';

  const prompt = `Analyze this live retail analytics snapshot and produce a concise, grounded executive merchandising & inventory alignment briefing. Use only the provided metrics; do not invent numbers.

Snapshot JSON:
${JSON.stringify(input, null, 2)}`;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction:
          'You are a senior retail merchandising and inventory planning analyst. Keep every statement concise, quantitative, and strictly grounded in the provided JSON snapshot.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: {
              type: Type.STRING,
              description: 'A sharp 1-sentence executive headline summarizing retail health.',
            },
            executiveSummary: {
              type: Type.STRING,
              description: 'A 2-3 sentence summary synthesizing revenue, stock balance, and segment demand.',
            },
            priorityActions: {
              type: Type.ARRAY,
              description: '3 to 4 concrete operational actions grounded in the data.',
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                  impactArea: { type: Type.STRING },
                },
                required: ['title', 'rationale', 'impactArea'],
              },
            },
            riskWatch: {
              type: Type.STRING,
              description: '1-2 sentence alert highlighting the main stockout or margin risk.',
            },
          },
          required: ['headline', 'executiveSummary', 'priorityActions', 'riskWatch'],
        },
      },
    })
  );

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response for executive briefing.');
  }

  const parsed = JSON.parse(rawText) as Omit<
    ExecutiveBriefingOutput,
    'generatedAt' | 'model'
  >;

  return {
    ...parsed,
    generatedAt: new Date().toISOString(),
    model,
  };
}

export interface PromotionCopyBriefInput {
  sku: string;
  productName: string;
  category: string;
  sellingPrice: number;
  recommendedDiscountPct: number;
  targetSegment: string;
  promotionScore: number;
  availableInventory: number;
  predictedDemand30d: number;
  expectedRevenue: number;
  expectedProfit: number;
  reasons: string[];
  companionProducts: Array<{
    name: string;
    confidence: number;
    lift: number;
  }>;
}

export interface PromotionCopyBriefOutput {
  campaignHeadline: string;
  emailSubject: string;
  emailBody: string;
  smsCopy: string;
  bundleSuggestion: string;
  strategicRationale: string;
  generatedAt: string;
  model: string;
}

export async function generatePromotionCopyBrief(
  input: PromotionCopyBriefInput
): Promise<PromotionCopyBriefOutput> {
  const ai = getGeminiClient();
  const model = 'gemini-4-hydrogen';

  const prompt = `Create personalized promotional campaign messaging and merchandising guidance for this ML-validated product promotion. Stay strictly aligned with the exact discount percentage (${input.recommendedDiscountPct}%), product price ($${input.sellingPrice}), target customer segment (${input.targetSegment}), and Apriori companion products.

Promotion Context JSON:
${JSON.stringify(input, null, 2)}`;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction:
          'You are a retail CRM and promotion strategist. Write crisp, realistic retail campaign assets tailored to the customer segment without fabricating discounts or claims outside the provided JSON.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            campaignHeadline: {
              type: Type.STRING,
              description: 'Storefront banner headline featuring the offer.',
            },
            emailSubject: {
              type: Type.STRING,
              description: 'Compelling, concise email subject line.',
            },
            emailBody: {
              type: Type.STRING,
              description: '2-3 sentence targeted promotional message for the segment.',
            },
            smsCopy: {
              type: Type.STRING,
              description: 'Concise SMS/push notification under 155 characters.',
            },
            bundleSuggestion: {
              type: Type.STRING,
              description: 'Cross-sell pairing tip using companionProducts if available, or category pairing.',
            },
            strategicRationale: {
              type: Type.STRING,
              description: '1-2 sentence explanation tying inventory level, demand, and margin safety together.',
            },
          },
          required: [
            'campaignHeadline',
            'emailSubject',
            'emailBody',
            'smsCopy',
            'bundleSuggestion',
            'strategicRationale',
          ],
        },
      },
    })
  );

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response for campaign brief.');
  }

  const parsed = JSON.parse(rawText) as Omit<
    PromotionCopyBriefOutput,
    'generatedAt' | 'model'
  >;

  return {
    ...parsed,
    generatedAt: new Date().toISOString(),
    model,
  };
}
