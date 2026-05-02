// RAG (검색-기반 답변) 모듈
// 요구사항: FR-03 문서 검색, TR-05 RAG
// Cloudflare Workers 환경 제약상 외부 벡터DB 대신 D1 + 키워드/토큰 유사도 기반 간이 RAG 구현
// (NFR-04 확장성: 추후 벡터DB 모듈 교체 가능하도록 인터페이스 분리)

export interface DocRow {
  id: number;
  title: string;
  category: string;
  content: string;
  keywords: string;
}

export interface ScoredDoc {
  id: number;
  title: string;
  category: string;
  content: string;
  similarity: number;
  snippet: string;
}

/**
 * 간단한 한국어 토큰화 (공백/조사 제거 기반)
 */
function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

/**
 * Jaccard + 키워드 가중치 기반 유사도
 */
function similarity(queryTokens: string[], doc: DocRow): number {
  const docTokens = new Set([
    ...tokenize(doc.title),
    ...tokenize(doc.content),
    ...tokenize(doc.keywords ?? ''),
  ]);
  const qSet = new Set(queryTokens);
  if (qSet.size === 0 || docTokens.size === 0) return 0;

  let inter = 0;
  for (const t of qSet) {
    if (docTokens.has(t)) inter += 1;
  }
  const jaccard = inter / (qSet.size + docTokens.size - inter);

  // keywords 필드 직접 매칭 가중치
  const kwList = (doc.keywords ?? '').toLowerCase().split(/[,\s]+/).filter(Boolean);
  let kwHits = 0;
  for (const t of qSet) {
    if (kwList.includes(t)) kwHits += 1;
  }
  const kwBoost = Math.min(0.4, kwHits * 0.12);

  // 제목 매칭 가중치
  const titleTokens = new Set(tokenize(doc.title));
  let titleHits = 0;
  for (const t of qSet) {
    if (titleTokens.has(t)) titleHits += 1;
  }
  const titleBoost = Math.min(0.3, titleHits * 0.1);

  return Math.min(1.0, jaccard + kwBoost + titleBoost);
}

function makeSnippet(content: string, queryTokens: string[]): string {
  const maxLen = 140;
  const lc = content.toLowerCase();
  for (const t of queryTokens) {
    const idx = lc.indexOf(t);
    if (idx !== -1) {
      const start = Math.max(0, idx - 30);
      const end = Math.min(content.length, idx + 110);
      let s = content.slice(start, end);
      if (start > 0) s = '...' + s;
      if (end < content.length) s = s + '...';
      return s;
    }
  }
  return content.slice(0, maxLen) + (content.length > maxLen ? '...' : '');
}

/**
 * D1에서 문서를 가져와 점수화 후 top-K 반환
 */
export async function searchDocuments(
  db: D1Database,
  normalizedQuery: string,
  topK = 3,
  threshold = 0.05
): Promise<ScoredDoc[]> {
  const tokens = tokenize(normalizedQuery);
  const { results } = await db
    .prepare('SELECT id, title, category, content, keywords FROM documents')
    .all<DocRow>();

  const scored: ScoredDoc[] = (results ?? [])
    .map((d) => {
      const sim = similarity(tokens, d);
      return {
        id: d.id,
        title: d.title,
        category: d.category,
        content: d.content,
        similarity: sim,
        snippet: makeSnippet(d.content, tokens),
      };
    })
    .filter((d) => d.similarity >= threshold)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK);

  return scored;
}

/**
 * FR-09 폴백: FAQ 키워드 매칭
 */
export async function findFaq(
  db: D1Database,
  normalizedQuery: string
): Promise<{ id: number; question: string; answer: string; score: number } | null> {
  const tokens = tokenize(normalizedQuery);
  const { results } = await db
    .prepare('SELECT id, question, answer, keywords FROM faqs')
    .all<{ id: number; question: string; answer: string; keywords: string }>();

  let best: { id: number; question: string; answer: string; score: number } | null = null;
  for (const f of results ?? []) {
    const docTokens = new Set([
      ...tokenize(f.question),
      ...tokenize(f.keywords ?? ''),
    ]);
    let hits = 0;
    for (const t of tokens) if (docTokens.has(t)) hits += 1;
    const score = tokens.length ? hits / tokens.length : 0;
    if (score > 0.2 && (!best || score > best.score)) {
      best = { id: f.id, question: f.question, answer: f.answer, score };
    }
  }
  return best;
}
