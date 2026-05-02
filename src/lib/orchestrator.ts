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

  // 정책 차단: 명확한 분쟁/법적 키워드가 있는 경우만 즉시 에스컬레이션
  // (단순 결제/환불 문의는 자동 응대 가능하므로 제외)
  const blockKeywords = ['소송', '고소', '신고', '분쟁', '환불거부', '주민등록', '주민번호', '카드번호', '계좌번호'];
  const hasBlockKeyword =
    analysis.is_sensitive &&
    (blockKeywords.some(k => questionText.includes(k)) ||
     analysis.keywords.some(k => blockKeywords.some(b => k.includes(b))));
  if (hasBlockKeyword) {
    return await escalate(db, inquiryId, 'policy_block', '민감/분쟁성 문의 정책 이관', questionText, analysis);
  }

  // 2) FR-03 문서 검색 (RAG): 원본 + 정규화 질의 + 키워드를 결합하여 재현율 향상
  const searchInput = [
    questionText,
    analysis.normalized_query || '',
    analysis.keywords.join(' ')
  ].filter(Boolean).join(' ');
  const docs = await searchDocuments(db, searchInput, 3);
  await logEvent(db, inquiryId, 'info', 'rag_search', `문서 ${docs.length}건 검색됨`, {
    docs: docs.map((d) => ({ id: d.id, sim: d.similarity })),
  });

  // 3) FR-04 답변 생성
  let answer_text = '';
  let confidence = 0.0;
  let source: 'gemini' | 'faq_template' | 'agent' = 'gemini';
  let used_sources: number[] = [];

  let geminiFailed = false;
  if (geminiApiKey) {
    try {
      const gen = await generateAnswer(geminiApiKey, geminiModel, questionText, docs);
      answer_text = gen.answer_text;
      confidence = gen.confidence;
      used_sources = gen.used_sources;
    } catch (err: any) {
      geminiFailed = true;
      const msg = String(err?.message ?? err);
      await logEvent(db, inquiryId, 'error', 'generate_error', msg);
      // 429(Quota) 등 호출 실패 시: RAG 검색 결과가 있으면 발췌 답변으로 폴백
      if (docs.length > 0) {
        const topDoc = docs[0];
        answer_text = `점주님, 문의하신 내용은 아래 내부 가이드 문서를 기준으로 안내드립니다.\n\n[참고 문서] ${topDoc.title}\n\n${topDoc.content}\n\n※ 현재 AI 답변 생성이 일시적으로 지연되어 가이드 문서 발췌로 회신드렸습니다. 추가 옵션 적용이나 화면별 세부 절차가 필요하시면 1577-3119(내선 안내)로 문의해 주시기 바랍니다.`;
        confidence = Math.min(0.7, topDoc.similarity + 0.35);
        used_sources = [topDoc.id];
        source = 'gemini';
        await logEvent(db, inquiryId, 'warn', 'rag_excerpt_fallback', 'Gemini 호출 실패 - RAG 발췌 답변으로 폴백');
      }
    }
  } else if (docs.length > 0) {
    // Gemini 미설정 시: RAG 검색 결과 발췌 답변 (프로토타입 폴백)
    const topDoc = docs[0];
    answer_text = `점주님, 문의하신 내용은 아래 내부 가이드 문서를 기준으로 안내드립니다.\n\n[참고 문서] ${topDoc.title}\n\n${topDoc.content}\n\n※ 추가 옵션 적용이나 화면별 세부 절차가 필요하시면 1577-3119로 문의해 주시기 바랍니다.`;
    confidence = Math.min(0.75, topDoc.similarity + 0.35);
    used_sources = [topDoc.id];
    source = 'gemini';
    await logEvent(db, inquiryId, 'info', 'rag_only_fallback', 'Gemini 미설정 - RAG 발췌 답변');
  }

  // 4) FR-09 폴백: 답변 생성 실패 시에만 FAQ 템플릿 사용
  // (RAG 결과가 충분한데 confidence만 낮은 경우는 FAQ로 덮어쓰지 않음)
  const noAnswer = !answer_text || answer_text.trim().length < 10;
  const noContext = docs.length === 0;
  if (noAnswer && noContext) {
    const faq = await findFaq(db, (analysis.normalized_query || '') + ' ' + questionText);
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
    '점주님, 문의하신 내용은 정확한 안내를 위해 담당 상담원에게 이관되었습니다. 영업일 기준 1일 이내에 등록된 연락처로 회신드리겠습니다. 긴급 사안일 경우 1577-3119(평일 09:00~18:00)로 직접 문의 주시기 바랍니다.';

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
