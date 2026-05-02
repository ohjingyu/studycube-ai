// Gemini AI API 연동 모듈
// 요구사항: TR-03 LLM, FR-02 질의 분석, FR-04 답변 생성

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export interface GeminiAnalysis {
  intent: string;
  keywords: string[];
  normalized_query: string;
  confidence: number;
  is_sensitive: boolean;
}

export interface GeminiAnswer {
  answer_text: string;
  confidence: number;
  used_sources: number[]; // 참조한 document id 목록
}

/**
 * Gemini API 호출 (단순 텍스트 생성)
 */
async function callGemini(
  apiKey: string,
  model: string,
  prompt: string,
  options?: { json?: boolean; temperature?: number }
): Promise<string> {
  const url = `${GEMINI_BASE}/models/${model}:generateContent?key=${apiKey}`;

  const body: any = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: options?.temperature ?? 0.3,
      maxOutputTokens: 1024,
    },
  };

  if (options?.json) {
    body.generationConfig.responseMimeType = 'application/json';
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API ${res.status}: ${errText}`);
  }

  const data: any = await res.json();
  const text =
    data?.candidates?.[0]?.content?.parts?.[0]?.text ??
    data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join('') ??
    '';
  return text.trim();
}

/**
 * FR-02 질의 분석: 의도/키워드/정규화 질의/신뢰도 추출
 */
export async function analyzeQuery(
  apiKey: string,
  model: string,
  question: string
): Promise<GeminiAnalysis> {
  const prompt = `당신은 한국어 고객 문의 분석기입니다. 다음 고객 문의를 분석하여 JSON으로만 응답하세요.

[고객 문의]
"${question}"

[출력 JSON 스키마]
{
  "intent": "문의 의도 (예: 비밀번호_재설정, 환불요청, 요금제_문의, 기술지원, 기타)",
  "keywords": ["핵심 키워드 3~6개 배열"],
  "normalized_query": "검색용으로 정규화된 한국어 질의 한 문장",
  "confidence": 0.0~1.0 사이의 분석 신뢰도,
  "is_sensitive": 민감/분쟁성 여부 (개인정보, 법적분쟁, 결제분쟁 등이면 true)
}

JSON 외 다른 텍스트는 출력하지 마세요.`;

  const text = await callGemini(apiKey, model, prompt, { json: true, temperature: 0.1 });
  try {
    const parsed = JSON.parse(text);
    return {
      intent: String(parsed.intent ?? '기타'),
      keywords: Array.isArray(parsed.keywords) ? parsed.keywords.map(String) : [],
      normalized_query: String(parsed.normalized_query ?? question),
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.5,
      is_sensitive: !!parsed.is_sensitive,
    };
  } catch {
    // 파싱 실패 시 기본값
    return {
      intent: '기타',
      keywords: [],
      normalized_query: question,
      confidence: 0.3,
      is_sensitive: false,
    };
  }
}

/**
 * FR-04 답변 생성: RAG 컨텍스트 기반
 */
export async function generateAnswer(
  apiKey: string,
  model: string,
  question: string,
  context: { id: number; title: string; content: string }[]
): Promise<GeminiAnswer> {
  const ctxBlock =
    context.length === 0
      ? '(참조 가능한 내부 문서가 없음)'
      : context
          .map(
            (d, i) =>
              `[문서 ${i + 1}] (id=${d.id}) 제목: ${d.title}\n내용: ${d.content}`
          )
          .join('\n\n');

  const prompt = `당신은 친절하고 정확한 한국어 고객 응대 AI 상담사입니다.
아래 [내부 문서]에 근거하여 [고객 문의]에 답변하세요.

규칙:
1. 반드시 [내부 문서] 내용에 근거하여 답변하고, 추측이나 환각(hallucination)을 피하세요.
2. 문서에 정보가 없으면 "관련 자료를 찾지 못했습니다"라고 명시하고 confidence를 0.3 이하로 설정하세요.
3. 답변은 정중한 존댓말로 4~8문장 이내로 작성하세요.
4. 답변에 사용한 문서의 id를 used_sources 배열에 포함하세요.
5. JSON 형식으로만 응답하세요.

[내부 문서]
${ctxBlock}

[고객 문의]
"${question}"

[출력 JSON 스키마]
{
  "answer_text": "고객에게 보여줄 한국어 답변",
  "confidence": 0.0~1.0 신뢰도,
  "used_sources": [참조한 문서 id 배열, 없으면 []]
}`;

  const text = await callGemini(apiKey, model, prompt, { json: true, temperature: 0.3 });
  try {
    const parsed = JSON.parse(text);
    return {
      answer_text: String(parsed.answer_text ?? '답변을 생성하지 못했습니다.'),
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.4,
      used_sources: Array.isArray(parsed.used_sources)
        ? parsed.used_sources.map((x: any) => Number(x)).filter((n: number) => !isNaN(n))
        : [],
    };
  } catch {
    return {
      answer_text: text || '답변 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.',
      confidence: 0.3,
      used_sources: [],
    };
  }
}
