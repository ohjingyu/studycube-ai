# AI 기반 자동 고객 응대 시스템 (Customer Support Automation)

> 요구사항명세서_2025800225_오진규.docx 기반으로 구축된 프로토타입

## 프로젝트 개요
- **이름**: AI 자동 고객응대 시스템
- **목적**: 반복 문의를 AI(Gemini)가 자동 처리하고, 응대 품질을 표준화하며, 운영 효율을 향상시키는 End-to-End 시스템 구축
- **주요 기능**:
  - 다채널 문의 접수 (채팅 / 이메일 / 입력 폼 / 웹)
  - Gemini AI 기반 질의 분석 (의도/키워드/정규화 질의)
  - 내부 문서 검색(RAG) 후 근거 기반 답변 생성
  - 신뢰도 임계값 미만 또는 정책 차단 시 자동 에스컬레이션
  - FAQ 템플릿 폴백 (모델 장애 대비)
  - 관리자 대시보드 (통계, 문의/응답/근거 조회, 에스컬레이션 처리, 지식베이스 관리, 운영 로그)
  - 권한 구분 (customer / agent / admin)

## 공개 URL
- **로컬 개발**: http://localhost:3000
- **샌드박스 공개 URL**: https://3000-ijerr2f1wi1agi4liyxcu-b237eb32.sandbox.novita.ai
- **헬스체크**: https://3000-ijerr2f1wi1agi4liyxcu-b237eb32.sandbox.novita.ai/api/health

## 화면 (사용자 인터페이스)
| 경로 | 설명 |
|---|---|
| `/` | 고객 채팅 상담 화면 (실시간 대화, 근거 문서 표시) |
| `/form` | 입력 폼 채널 (이름/이메일/내용 작성) |
| `/admin` | 관리자/상담원 콘솔 (로그인 후 접근) |

### 테스트 계정
| 아이디 | 비밀번호 | 역할 |
|---|---|---|
| admin | admin1234 | 관리자 |
| agent1 | agent1234 | 상담원 |
| agent2 | agent1234 | 상담원 |
| customer1 | cust1234 | 고객 |

## API 명세 (기능 진입점)

### 인증 (FR-10 권한 구분)
| Method | Path | 설명 |
|---|---|---|
| POST | `/api/auth/login` | `{ username, password }` → user 객체 |

### 문의 처리 (FR-01 ~ FR-09)
| Method | Path | 설명 |
|---|---|---|
| POST | `/api/inquiries` | 문의 접수 + 분석 + RAG + 답변 + (필요시) 에스컬레이션 일괄 실행 |
| GET | `/api/inquiries/:id` | 문의 상세 (분석/응답/근거 문서/에스컬레이션 포함) |
| GET | `/api/sessions/:sid/messages` | 세션 단위 대화 이력 |

POST `/api/inquiries` Body:
```json
{
  "question_text": "비밀번호 재설정 방법",
  "customer_name": "홍길동",
  "customer_email": "hong@example.com",
  "channel": "chat | email | form | web",
  "session_id": "sess_xxx"
}
```

응답 예시:
```json
{
  "inquiry_id": 1,
  "status": "answered | escalated | failed",
  "answer_text": "...",
  "confidence": 0.62,
  "source": "gemini | faq_template | agent",
  "retrieved_docs": [{ "id": 1, "title": "...", "similarity": 0.27, "snippet": "..." }],
  "escalated": false,
  "intent": "비밀번호_재설정",
  "keywords": ["비밀번호", "재설정"]
}
```

### 관리자 (FR-08)
| Method | Path | 설명 |
|---|---|---|
| GET | `/api/admin/stats` | 대시보드 통계 (총 문의 / 자동화율 / 평균 신뢰도 등) |
| GET | `/api/admin/inquiries?status=&channel=&q=&limit=` | 문의 목록 조회 (필터 검색) |
| GET | `/api/admin/escalations?status=` | 에스컬레이션 목록 |
| PATCH | `/api/admin/escalations/:id` | 에스컬레이션 상태 변경 / 담당자 지정 |
| GET | `/api/admin/documents` | 지식베이스 문서 목록 |
| GET | `/api/admin/documents/:id` | 문서 상세 |
| POST | `/api/admin/documents` | 새 문서 추가 |
| PUT | `/api/admin/documents/:id` | 문서 수정 |
| DELETE | `/api/admin/documents/:id` | 문서 삭제 |
| GET | `/api/admin/logs?level=&limit=` | 운영 로그 조회 |

### 시스템
| Method | Path | 설명 |
|---|---|---|
| GET | `/api/health` | 헬스체크 (Gemini 설정 여부 포함) |

## 데이터 아키텍처

### 데이터 모델 (자료사전 기반)
- **users** — 사용자 (customer/agent/admin)
- **documents** — 내부 기술/제품 문서 (RAG 검색 대상)
- **faqs** — FAQ/템플릿 응답 (FR-09 폴백)
- **inquiries** — 문의 원본 (Inquiry)
- **analyzed_queries** — 질의 분석 결과 (AnalyzedQuery)
- **responses** — 생성된 답변 (GeneratedResponse)
- **response_sources** — 답변별 근거 문서 매핑 (RetrievedDocument)
- **escalations** — 에스컬레이션 티켓 (EscalationTicket)
- **operation_logs** — 운영 로그

### 저장 서비스
- **Cloudflare D1 (SQLite)** — 모든 영속 데이터 저장 (운영DB 역할 — SR-05)
- 향후 확장: Cloudflare Vectorize (벡터DB 교체), R2 (대용량 문서)

### 데이터 흐름 (자료흐름도)
```
고객 → /api/inquiries (POST)
  → [1.0 문의 접수] inquiries INSERT
  → [2.0 질의 분석] Gemini analyzeQuery → analyzed_queries INSERT
  → [3.0 문서 검색] D1 documents 토큰/키워드 유사도 → ScoredDoc[]
  → [4.0 답변 생성] Gemini generateAnswer + RAG context → responses INSERT
  → [5.0 에스컬레이션 판정] confidence < 0.45 → escalations INSERT
  → 응답 반환 + operation_logs 기록
```

## 사용자 가이드

### 1. 고객 — 채팅 상담 (`/`)
1. 메인 페이지에서 자연어로 문의 입력 → 전송
2. AI가 내부 문서를 검색하여 근거와 함께 답변
3. 추가 질문은 같은 세션에서 이어서 질문 가능
4. 신뢰도가 낮으면 "상담원 이관" 안내가 표시됨

### 2. 고객 — 입력 폼 (`/form`)
1. 이름 / 이메일 / 채널 / 문의 내용 입력 → 제출
2. AI 답변과 근거 문서가 즉시 표시됨

### 3. 관리자 (`/admin`)
1. 로그인 (admin / admin1234)
2. **대시보드**: 자동화율, 평균 신뢰도, 채널별/일자별 통계
3. **문의 목록**: 검색/상태/채널 필터, 상세 보기 (분석 결과 + 근거 문서 + 에스컬레이션)
4. **에스컬레이션**: 상태 변경 (pending → in_progress → resolved), 담당자 지정, 처리 메모
5. **지식베이스**: 문서 등록/수정/삭제 (RAG 검색 대상이 즉시 갱신됨)
6. **운영 로그**: info/warn/error 레벨별 조회

## 기술 스택 (요구사항 매핑)
| 분류 | 기술 | 명세서 매핑 |
|---|---|---|
| Frontend | Hono JSX SSR + Tailwind CSS + Vanilla JS | TR-01 (React/Next.js의 경량 대안) |
| Backend | Hono on Cloudflare Workers | TR-02 (Python/FastAPI의 엣지 대안) |
| LLM | Google Gemini API (gemini-2.5-flash) | TR-03, 용어/약어 "Gemini Ai" 정의 |
| Orchestration | 커스텀 모듈 (`src/lib/orchestrator.ts`) | TR-04 (LangChain 대체) |
| RAG | D1 + 한국어 토큰화 + Jaccard 유사도 + 키워드 가중치 | TR-05 (FAISS/ChromaDB 대체 — 프로토타입 단계) |
| Logging | `operation_logs` 테이블 + 콘솔 | TR-06 |
| Fallback | FAQ 템플릿 + 상담원 이관 | TR-07, FR-09 |
| DB | Cloudflare D1 (SQLite) | SR-04, SR-05 (PostgreSQL/MongoDB 대체) |
| Auth | 간이 username/password (D1) | SR-06, FR-10 |

## Gemini API 키 설정

### 로컬 개발
1. https://aistudio.google.com/app/apikey 에서 API 키 발급
2. `/home/user/webapp/.dev.vars` 파일 편집:
   ```
   GEMINI_API_KEY=your-api-key-here
   GEMINI_MODEL=gemini-2.5-flash
   ```
3. PM2 재시작: `pm2 restart webapp`

> Gemini 키가 없어도 시스템은 동작합니다 — RAG 검색 결과 발췌 답변 + FAQ 폴백으로 자동 전환됩니다.

### 프로덕션 (Cloudflare Pages)
```bash
npx wrangler pages secret put GEMINI_API_KEY --project-name webapp
```

## 개발 / 배포

### 로컬 실행
```bash
npm install
npm run db:migrate:local      # D1 마이그레이션 적용
npm run db:seed               # 시드 데이터 삽입
npm run build
pm2 start ecosystem.config.cjs
curl http://localhost:3000/api/health
```

### 데이터베이스 초기화
```bash
npm run db:reset              # D1 로컬 DB 완전 초기화 + 시드
```

### 프로덕션 배포 (Cloudflare Pages)
```bash
# 1) 프로덕션 D1 생성 후 wrangler.jsonc의 database_id 업데이트
npx wrangler d1 create webapp-production
# 2) 마이그레이션 적용
npm run db:migrate:prod
# 3) 시크릿 등록
npx wrangler pages secret put GEMINI_API_KEY --project-name webapp
# 4) 배포
npm run deploy:prod
```

## 현재 구현된 기능 (요구사항 대비)
- ✅ FR-01 다채널 문의 접수 (chat / email / form / web)
- ✅ FR-02 Gemini 기반 질의 분석 (의도/키워드/정규화 질의/신뢰도)
- ✅ FR-03 RAG 문서 검색 (D1 기반 한국어 키워드+조사 정규화 유사도)
- ✅ FR-04 근거 기반 답변 생성
- ✅ FR-05 근거 문서 운영자 조회 (response_sources 매핑)
- ✅ FR-06 전체 이력 저장 (inquiries / analyzed_queries / responses / response_sources / escalations / operation_logs)
- ✅ FR-07 신뢰도/정책 기반 자동 에스컬레이션
- ✅ FR-08 관리자 대시보드 (통계 + 목록 + 상세 + 처리)
- ✅ FR-09 FAQ 템플릿 폴백
- ✅ FR-10 권한 구분 (customer / agent / admin)
- ✅ NFR-02 환각 최소화 (RAG 컨텍스트 강제 + 미보유 시 confidence 하향 지시)
- ✅ NFR-04 모듈화 구조 (orchestrator / rag / gemini 모듈 분리)
- ✅ NFR-05 운영 로그 + 관리자 화면 추적

## 미구현 / 후속 확장 범위
- ❌ 실제 외부 메신저(KakaoTalk/Slack 등) 연동 — 후속 단계
- ❌ 다국어 지원 — 현재 한국어 위주
- ❌ 결제/CRM 통합
- ❌ 진정한 벡터 임베딩 기반 검색 (현재는 토큰/키워드 기반 간이 RAG) — Cloudflare Vectorize 또는 외부 벡터DB 통합 시 교체
- ❌ 비밀번호 해시화 (현재 평문 — 프로토타입)
- ❌ 음성 채널 연동
- ❌ FAQ 자동 갱신 (운영 로그 → FAQ)

## 다음 개발 권장 단계
1. **Gemini API 키 등록** — 실제 LLM 답변 품질 확인
2. **벡터 임베딩 도입** — `text-embedding-004` + Cloudflare Vectorize로 교체하여 의미 기반 검색 강화
3. **JWT 인증** — 현재 간이 인증을 JWT 토큰 기반으로 전환
4. **비밀번호 해시화** (bcrypt or Web Crypto)
5. **개인정보 마스킹** (NFR-03 보안성)
6. **상담원 응대 화면 보강** — 에스컬레이션 큐 실시간 알림 / 답변 작성 UI
7. **A/B 프롬프트 실험** — 응답 품질 모니터링 후 프롬프트 개선 파이프라인
8. **외부 메신저 채널 어댑터** — Webhook 기반 KakaoTalk 등 연동
9. **테스트 코드 작성** — 단위/통합 테스트
10. **실제 Cloudflare Pages 배포** — 프로덕션 D1 + Secret 설정

## 배포 상태
- **플랫폼**: Cloudflare Pages (Workers Runtime)
- **상태**: ✅ 로컬 샌드박스 동작 중 / ⏳ 프로덕션 미배포
- **마지막 업데이트**: 2026-05-02
