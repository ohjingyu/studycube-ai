// 오케스트레이터: 문의 -> 분석 -> 검색 -> 답변 -> 저장 -> (필요 시) 에스컬레이션
// 요구사항: TR-04 Orchestration, FR-01~FR-09 End-to-End 흐름

import { analyzeQuery, generateAnswer } from './gemini';
import { searchDocuments, findFaq, type ScoredDoc } from './rag';

export interface ProcessResult {
  inquiry_id: number;
  status: 'answered' | 'escalated' | 'failed';
  answer_text: string;
  confidence: number;
  source: 'gemini' | 'faq_template' | 'agent';
  retrieved_docs: ScoredDoc[];
  escalated: boolean;
  escalation_reason?: string;
  intent?: string;
  keywords?: string[];
}

const CONFIDENCE_THRESHOLD = 0.45; // 이하이면 에스컬레이션 (QR-04)

async function logEvent(
  db: D1Database,
  inquiryId: number | null,
  level: 'info' | 'warn' | 'error',
  event: string,
  message: string,
  payload?: any
) {
  try {
    await db
      .prepare(
        'INSERT INTO operation_logs (inquiry_id, level, event, message, payload) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(inquiryId, level, event, message, payload ? JSON.stringify(payload) : null)
      .run();
  } catch (e) {
    // 로그 실패는 무시
  }
}

export async function processInquiry(
  db: D1Database,
  geminiApiKey: string | undefined,
  geminiModel: string,
  inquiryId: number,
  questionText: string
): Promise<ProcessResult> {
  // 상태: analyzing
  await db.prepare('UPDATE inquiries SET status = ? WHERE id = ?').bind('analyzing', inquiryId).run();
  await logEvent(db, inquiryId, 'info', 'analyze_start', '질의 분석 시작');

  // 1) FR-02 질의 분석
  let analysis = {
    intent: '기타',
    keywords: [] as string[],
    normalized_query: questionText,
    confidence: 0.5,
    is_sensitive: false,
  };

  if (geminiApiKey) {
    try {
      analysis = await analyzeQuery(geminiApiKey, geminiModel, questionText);
    } catch (err: any) {
      await logEvent(db, inquiryId, 'warn', 'analyze_error', String(err?.message ?? err));
    }
  } else {
    await logEvent(db, inquiryId, 'warn', 'no_api_key', 'GEMINI_API_KEY 미설정 - 분석 단계 스킵');
  }

  await db
    .prepare(
      'INSERT INTO analyzed_queries (inquiry_id, intent, keywords, normalized_query, confidence) VALUES (?, ?, ?, ?, ?)'
    )
    .bind(
      inquiryId,
      analysis.intent,
      analysis.keywords.join(','),
      analysis.normalized_query,
      analysis.confidence
    )
    .run();

  // 정책 차단: 민감/분쟁성 문의는 즉시 에스컬레이션
  if (analysis.is_sensitive) {
    return await escalate(db, inquiryId, 'policy_block', '민감/분쟁성 문의 정책 이관', questionText, analysis);
  }

  // 2) FR-03 문서 검색 (RAG)
  const docs = await searchDocuments(db, analysis.normalized_query || questionText, 3);
  await logEvent(db, inquiryId, 'info', 'rag_search', `문서 ${docs.length}건 검색됨`, {
    docs: docs.map((d) => ({ id: d.id, sim: d.similarity })),
  });

  // 3) FR-04 답변 생성
  let answer_text = '';
  let confidence = 0.0;
  let source: 'gemini' | 'faq_template' | 'agent' = 'gemini';
  let used_sources: number[] = [];

  if (geminiApiKey) {
    try {
      const gen = await generateAnswer(geminiApiKey, geminiModel, questionText, docs);
      answer_text = gen.answer_text;
      confidence = gen.confidence;
      used_sources = gen.used_sources;
    } catch (err: any) {
      await logEvent(db, inquiryId, 'error', 'generate_error', String(err?.message ?? err));
    }
  } else if (docs.length > 0) {
    // Gemini 미설정 시: RAG 검색 결과 발췌 답변 (프로토타입 폴백)
    const topDoc = docs[0];
    answer_text = `안녕하세요. 문의하신 내용에 대해 내부 문서 기반으로 답변드립니다.\n\n[${topDoc.title}]\n${topDoc.content}\n\n추가 도움이 필요하시면 상담원에게 이관해 드리겠습니다.`;
    confidence = Math.min(0.75, topDoc.similarity + 0.35);
    used_sources = [topDoc.id];
    source = 'gemini';
    await logEvent(db, inquiryId, 'info', 'rag_only_fallback', 'Gemini 미설정 - RAG 발췌 답변');
  }

  // 4) FR-09 폴백: 답변 생성 실패 시 FAQ 템플릿
  if (!answer_text || confidence < 0.2) {
    const faq = await findFaq(db, analysis.normalized_query || questionText);
    if (faq) {
      answer_text = faq.answer;
      confidence = Math.max(confidence, 0.6);
      source = 'faq_template';
      await logEvent(db, inquiryId, 'info', 'faq_fallback', `FAQ ${faq.id} 사용`);
    }
  }

  // 5) 에스컬레이션 판정 (QR-04)
  if (!answer_text) {
    return await escalate(
      db,
      inquiryId,
      'model_failure',
      '답변 생성 실패 - 상담원 이관',
      questionText,
      analysis
    );
  }

  if (confidence < CONFIDENCE_THRESHOLD) {
    // 답변은 저장하되 에스컬레이션도 발생
    const respId = await saveResponse(db, inquiryId, answer_text, source, confidence, geminiModel, docs, used_sources);
    await db.prepare('UPDATE inquiries SET status = ? WHERE id = ?').bind('escalated', inquiryId).run();
    await db
      .prepare(
        'INSERT INTO escalations (inquiry_id, reason, status) VALUES (?, ?, ?)'
      )
      .bind(inquiryId, 'low_confidence', 'pending')
      .run();
    await logEvent(db, inquiryId, 'warn', 'escalated', `신뢰도 ${confidence} < ${CONFIDENCE_THRESHOLD}`);
    return {
      inquiry_id: inquiryId,
      status: 'escalated',
      answer_text,
      confidence,
      source,
      retrieved_docs: docs,
      escalated: true,
      escalation_reason: 'low_confidence',
      intent: analysis.intent,
      keywords: analysis.keywords,
    };
  }

  // 6) 정상 답변 저장 (FR-06)
  await saveResponse(db, inquiryId, answer_text, source, confidence, geminiModel, docs, used_sources);
  await db.prepare('UPDATE inquiries SET status = ? WHERE id = ?').bind('answered', inquiryId).run();
  await logEvent(db, inquiryId, 'info', 'answered', '응답 저장 완료', { confidence, source });

  return {
    inquiry_id: inquiryId,
    status: 'answered',
    answer_text,
    confidence,
    source,
    retrieved_docs: docs,
    escalated: false,
    intent: analysis.intent,
    keywords: analysis.keywords,
  };
}

async function saveResponse(
  db: D1Database,
  inquiryId: number,
  answer_text: string,
  source: 'gemini' | 'faq_template' | 'agent',
  confidence: number,
  modelName: string,
  docs: ScoredDoc[],
  usedSourceIds: number[]
): Promise<number> {
  const result = await db
    .prepare(
      'INSERT INTO responses (inquiry_id, answer_text, source, confidence, model_name) VALUES (?, ?, ?, ?, ?)'
    )
    .bind(inquiryId, answer_text, source, confidence, modelName)
    .run();
  const responseId = Number(result.meta.last_row_id);

  // 근거 문서 매핑 (FR-05) - used_sources 우선, 없으면 검색된 docs 모두
  const sourcesToSave = docs.filter(
    (d) => usedSourceIds.length === 0 || usedSourceIds.includes(d.id)
  );

  for (const doc of sourcesToSave) {
    await db
      .prepare(
        'INSERT INTO response_sources (response_id, document_id, similarity_score, snippet) VALUES (?, ?, ?, ?)'
      )
      .bind(responseId, doc.id, doc.similarity, doc.snippet)
      .run();
  }

  return responseId;
}

async function escalate(
  db: D1Database,
  inquiryId: number,
  reason: string,
  message: string,
  questionText: string,
  analysis: { intent: string; keywords: string[] }
): Promise<ProcessResult> {
  await db.prepare('UPDATE inquiries SET status = ? WHERE id = ?').bind('escalated', inquiryId).run();
  await db
    .prepare('INSERT INTO escalations (inquiry_id, reason, status) VALUES (?, ?, ?)')
    .bind(inquiryId, reason, 'pending')
    .run();
  await logEvent(db, inquiryId, 'warn', 'escalated', message, { reason });

  const fallbackText =
    '문의해 주신 내용은 정확한 답변을 위해 담당 상담원에게 이관되었습니다. 영업일 기준 1일 이내에 등록된 연락처로 답변드리겠습니다.';

  return {
    inquiry_id: inquiryId,
    status: 'escalated',
    answer_text: fallbackText,
    confidence: 0,
    source: 'agent',
    retrieved_docs: [],
    escalated: true,
    escalation_reason: reason,
    intent: analysis.intent,
    keywords: analysis.keywords,
  };
}
