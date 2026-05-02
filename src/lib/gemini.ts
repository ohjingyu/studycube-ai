// Gemini AI API 연동 모듈
// 요구사항: TR-03 LLM, FR-02 질의 분석, FR-04 답변 생성

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

/**
 * Gemini가 반환한 텍스트에서 JSON을 견고하게 파싱
 * - 코드 펜스 제거
 * - 흔한 오타 보정 (예: ""key" → "key")
 * - 첫 { ... 마지막 } 사이만 추출
 */
function robustJsonParse(text: string): any | null {
  if (!text) return null;
  let s = text.trim();
  // 코드 펜스 제거
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
  // 첫 '{' ~ 마지막 '}' 추출
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start !== -1 && end > start) s = s.slice(start, end + 1);

  // 1차 시도
  try { return JSON.parse(s); } catch {}

  // 흔한 오타 보정: ""key" → "key" / "" → "
  let fixed = s.replace(/""(\w+)"/g, '"$1"');
  // 트레일링 콤마 제거
  fixed = fixed.replace(/,\s*([}\]])/g, '$1');
  try { return JSON.parse(fixed); } catch {}

  return null;
}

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
      maxOutputTokens: 4096,
    },
  };

  if (options?.json) {
    body.generationConfig.responseMimeType = 'application/json';
  }

  // gemini-2.5 계열은 thinking 토큰을 별도로 소비하므로 thinkingBudget=0으로 비활성화
  if (model.includes('2.5')) {
    body.generationConfig.thinkingConfig = { thinkingBudget: 0 };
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
  const parsed = robustJsonParse(text);
  if (parsed) {
    return {
      intent: String(parsed.intent ?? '기타'),
      keywords: Array.isArray(parsed.keywords) ? parsed.keywords.map(String) : [],
      normalized_query: String(parsed.normalized_query ?? question),
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.5,
      is_sensitive: !!parsed.is_sensitive,
    };
  }
  return {
    intent: '기타',
    keywords: [],
    normalized_query: question,
    confidence: 0.3,
    is_sensitive: false,
  };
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

  const prompt = `당신은 스터디큐브 시스템(키오스크 + 관리자페이지)을 운영하는 **점주(=센터 관리자)**를 지원하는 한국어 기술지원 어시스턴트입니다.
질문자는 일반 고객이 아니라 매장을 운영하는 점주이므로, 운영자에게 보고/안내하는 어투로 정확하고 실무적으로 답변하세요.
아래 [내부 문서]에 근거하여 [점주 문의]에 답변합니다.

[작성 규칙]
1. 호칭/어투: 상대를 "점주님" 또는 "관리자님"으로 호칭하고, 정중하지만 군더더기 없는 실무용 존댓말을 사용합니다.
   - 권장 표현: "~확인하실 수 있습니다", "~설정하시면 됩니다", "~기능을 사용하시기 바랍니다"
   - 지양 표현: "고객님", "이용에 불편을 드려 죄송합니다", 과도한 사과·감성 멘트
2. 구조: 다음 순서를 따르되, 해당 정보가 없으면 그 항목은 생략합니다.
   ① 한 줄 요약 (질문에 대한 결론)
   ② 처리 경로 / 메뉴 위치 (예: "관리자페이지 > 사용자관리 > 메모")
   ③ 단계별 절차 (1) 2) 3) ... 형태, 화면명·버튼명은 따옴표로 명시)
   ④ 주의사항·옵션 설정 (관리자페이지에서 설정해야 동작하는 옵션, 권한 제한, 부관리자 제약 등)
   ⑤ 추가 안내 (관련 메뉴, 추가로 점검할 항목, 고객센터 1577-3119 안내는 불가피한 경우에만)
3. 상세도: 화면 위치·버튼명·옵션명·필드명·기본값·제약 조건을 [내부 문서]에서 추출해 구체적으로 적습니다.
   문서에 명시된 수치(예: "최대 5년", "60일", "분당 60회")는 반드시 그대로 인용합니다.
4. 길이: 7~14문장 또는 절차 단계가 충분히 이해되도록 작성하되, 불필요한 미사여구는 제거합니다.
   필요하면 줄바꿈으로 단계/항목을 구분합니다.
5. 근거 충실성: [내부 문서]에 없는 사실은 만들지 않습니다. 정보가 부족하면 "현재 문서에서 확인되는 범위는 ~ 이며, 그 외 항목은 1577-3119로 확인이 필요합니다"라고 명시하고 confidence를 0.3 이하로 둡니다.
6. 사용한 문서 id를 used_sources 배열에 모두 포함합니다.
7. JSON 형식으로만 응답하세요. answer_text 안에는 줄바꿈(\\n) 사용을 허용합니다.

[내부 문서]
${ctxBlock}

[점주 문의]
"${question}"

[출력 JSON 스키마]
{
  "answer_text": "점주에게 보여줄 한국어 답변(7~14문장, 절차는 단계별로 줄바꿈)",
  "confidence": 0.0~1.0 신뢰도,
  "used_sources": [참조한 문서 id 배열, 없으면 []]
}`;

  const text = await callGemini(apiKey, model, prompt, { json: true, temperature: 0.3 });
  const parsed = robustJsonParse(text);
  if (parsed) {
    return {
      answer_text: String(parsed.answer_text ?? '답변을 생성하지 못했습니다.'),
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.4,
      used_sources: Array.isArray(parsed.used_sources)
        ? parsed.used_sources.map((x: any) => Number(x)).filter((n: number) => !isNaN(n))
        : [],
    };
  }
  // 파싱 실패: 텍스트 자체가 답변일 가능성도 있으므로 그대로 반환
  return {
    answer_text: text || '답변 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.',
    confidence: 0.3,
    used_sources: [],
  };
}
