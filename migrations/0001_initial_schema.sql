-- AI 기반 자동 고객 응대 시스템 초기 스키마
-- 요구사항명세서 FR-01 ~ FR-10 기반

-- 사용자 테이블 (FR-10 권한 구분: customer, agent, admin)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer', -- customer | agent | admin
  email TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 내부 기술/제품 문서 테이블 (SR-03, FR-03 RAG 기반 문서 검색)
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  category TEXT,
  content TEXT NOT NULL,
  keywords TEXT, -- 콤마 구분 키워드 (간이 검색용)
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- FAQ/템플릿 응답 테이블 (FR-09 폴백)
CREATE TABLE IF NOT EXISTS faqs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  keywords TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 문의 테이블 (FR-01 문의 접수, 자료사전 Inquiry)
CREATE TABLE IF NOT EXISTS inquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER, -- 비로그인 가능, NULL 허용
  customer_name TEXT,
  customer_email TEXT,
  channel TEXT NOT NULL DEFAULT 'web', -- chat | email | form | web
  question_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received', -- received | analyzing | answered | escalated | failed
  session_id TEXT, -- 동일 세션의 연속 대화 추적
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES users(id)
);

-- 질의 분석 결과 테이블 (FR-02, 자료사전 AnalyzedQuery)
CREATE TABLE IF NOT EXISTS analyzed_queries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inquiry_id INTEGER NOT NULL,
  intent TEXT, -- 의도 분류 결과
  keywords TEXT, -- 추출 키워드 (콤마 구분)
  normalized_query TEXT, -- 검색용 정규화 질의
  confidence REAL DEFAULT 0.0, -- 분석 신뢰도 0~1
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (inquiry_id) REFERENCES inquiries(id) ON DELETE CASCADE
);

-- 응답(생성된 답변) 테이블 (FR-04, 자료사전 GeneratedResponse)
CREATE TABLE IF NOT EXISTS responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inquiry_id INTEGER NOT NULL,
  answer_text TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'gemini', -- gemini | faq_template | agent
  confidence REAL DEFAULT 0.0, -- 답변 신뢰도
  model_name TEXT, -- 예: gemini-2.5-flash
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (inquiry_id) REFERENCES inquiries(id) ON DELETE CASCADE
);

-- 응답 근거 문서 매핑 테이블 (FR-05 근거 제시, 자료사전 RetrievedDocument)
CREATE TABLE IF NOT EXISTS response_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  response_id INTEGER NOT NULL,
  document_id INTEGER NOT NULL,
  similarity_score REAL DEFAULT 0.0,
  snippet TEXT,
  FOREIGN KEY (response_id) REFERENCES responses(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES documents(id)
);

-- 에스컬레이션 테이블 (FR-07, 자료사전 EscalationTicket)
CREATE TABLE IF NOT EXISTS escalations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inquiry_id INTEGER NOT NULL,
  reason TEXT NOT NULL, -- low_confidence | policy_block | model_failure | manual
  assigned_agent_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | in_progress | resolved
  resolution_note TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  resolved_at DATETIME,
  FOREIGN KEY (inquiry_id) REFERENCES inquiries(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_agent_id) REFERENCES users(id)
);

-- 운영 로그 테이블 (FR-06 이력 저장, NFR-05 유지보수성)
CREATE TABLE IF NOT EXISTS operation_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inquiry_id INTEGER,
  level TEXT NOT NULL DEFAULT 'info', -- info | warn | error
  event TEXT NOT NULL, -- 이벤트 종류
  message TEXT,
  payload TEXT, -- JSON 문자열
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 인덱스
CREATE INDEX IF NOT EXISTS idx_inquiries_status ON inquiries(status);
CREATE INDEX IF NOT EXISTS idx_inquiries_created_at ON inquiries(created_at);
CREATE INDEX IF NOT EXISTS idx_inquiries_session ON inquiries(session_id);
CREATE INDEX IF NOT EXISTS idx_responses_inquiry ON responses(inquiry_id);
CREATE INDEX IF NOT EXISTS idx_escalations_status ON escalations(status);
CREATE INDEX IF NOT EXISTS idx_documents_category ON documents(category);
CREATE INDEX IF NOT EXISTS idx_logs_created_at ON operation_logs(created_at);
