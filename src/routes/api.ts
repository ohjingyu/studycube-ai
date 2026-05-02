// 백엔드 REST API (FR-01 ~ FR-10)
// TR-02 Backend: Hono 기반 (Python/FastAPI 대신 Cloudflare Workers + Hono로 구현)

import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Bindings } from '../lib/types';
import { processInquiry } from '../lib/orchestrator';

const api = new Hono<{ Bindings: Bindings }>();

api.use('/*', cors());

// =====================================================
// 인증 (간이 - FR-10 권한 구분)
// =====================================================
api.post('/auth/login', async (c) => {
  const { username, password } = await c.req.json<{ username: string; password: string }>();
  const user = await c.env.DB.prepare(
    'SELECT id, username, display_name, role, email FROM users WHERE username = ? AND password = ?'
  )
    .bind(username, password)
    .first();
  if (!user) return c.json({ error: '아이디 또는 비밀번호가 올바르지 않습니다.' }, 401);
  return c.json({ user });
});

// =====================================================
// FR-01 문의 접수 + 전체 파이프라인 실행
// =====================================================
api.post('/inquiries', async (c) => {
  const body = await c.req.json<{
    question_text: string;
    customer_name?: string;
    customer_email?: string;
    channel?: string;
    session_id?: string;
    customer_id?: number;
  }>();

  if (!body.question_text || body.question_text.trim().length < 2) {
    return c.json({ error: '문의 내용을 입력해 주세요.' }, 400);
  }

  // 채널 검증
  const channel = ['chat', 'email', 'form', 'web'].includes(body.channel ?? '')
    ? body.channel
    : 'web';

  // Inquiry 저장
  const result = await c.env.DB.prepare(
    `INSERT INTO inquiries (customer_id, customer_name, customer_email, channel, question_text, status, session_id)
     VALUES (?, ?, ?, ?, ?, 'received', ?)`
  )
    .bind(
      body.customer_id ?? null,
      body.customer_name ?? null,
      body.customer_email ?? null,
      channel,
      body.question_text.trim(),
      body.session_id ?? null
    )
    .run();

  const inquiryId = Number(result.meta.last_row_id);

  // 오케스트레이터: 분석 -> RAG -> 답변 -> 저장
  const apiKey = c.env.GEMINI_API_KEY;
  const model = c.env.GEMINI_MODEL ?? 'gemini-2.5-flash';

  try {
    const processed = await processInquiry(
      c.env.DB,
      apiKey,
      model,
      inquiryId,
      body.question_text.trim()
    );
    return c.json({
      inquiry_id: inquiryId,
      ...processed,
    });
  } catch (err: any) {
    await c.env.DB.prepare('UPDATE inquiries SET status = ? WHERE id = ?')
      .bind('failed', inquiryId)
      .run();
    return c.json(
      {
        inquiry_id: inquiryId,
        status: 'failed',
        error: String(err?.message ?? err),
      },
      500
    );
  }
});

// 단일 문의 상세 (근거 문서 포함)
api.get('/inquiries/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const inquiry = await c.env.DB.prepare('SELECT * FROM inquiries WHERE id = ?').bind(id).first();
  if (!inquiry) return c.json({ error: 'Not found' }, 404);

  const analysis = await c.env.DB.prepare(
    'SELECT * FROM analyzed_queries WHERE inquiry_id = ? ORDER BY id DESC LIMIT 1'
  )
    .bind(id)
    .first();

  const responses = await c.env.DB.prepare(
    'SELECT * FROM responses WHERE inquiry_id = ? ORDER BY id ASC'
  )
    .bind(id)
    .all();

  // 각 응답의 근거 문서
  const responseList: any[] = [];
  for (const r of responses.results ?? []) {
    const sources = await c.env.DB.prepare(
      `SELECT rs.similarity_score, rs.snippet, d.id as doc_id, d.title, d.category
       FROM response_sources rs JOIN documents d ON d.id = rs.document_id
       WHERE rs.response_id = ? ORDER BY rs.similarity_score DESC`
    )
      .bind((r as any).id)
      .all();
    responseList.push({ ...r, sources: sources.results ?? [] });
  }

  const escalations = await c.env.DB.prepare(
    `SELECT e.*, u.display_name as agent_name
     FROM escalations e LEFT JOIN users u ON u.id = e.assigned_agent_id
     WHERE e.inquiry_id = ? ORDER BY e.id DESC`
  )
    .bind(id)
    .all();

  return c.json({
    inquiry,
    analysis,
    responses: responseList,
    escalations: escalations.results ?? [],
  });
});

// 세션 기준 대화 이력 (고객 화면 - 추가 질문 컨텍스트)
api.get('/sessions/:sid/messages', async (c) => {
  const sid = c.req.param('sid');
  const { results } = await c.env.DB.prepare(
    `SELECT i.id as inquiry_id, i.question_text, i.created_at as q_at, i.status,
            r.answer_text, r.source, r.confidence, r.created_at as a_at
     FROM inquiries i LEFT JOIN responses r ON r.inquiry_id = i.id
     WHERE i.session_id = ? ORDER BY i.id ASC`
  )
    .bind(sid)
    .all();
  return c.json({ messages: results ?? [] });
});

// =====================================================
// FR-08 관리자 조회
// =====================================================
api.get('/admin/inquiries', async (c) => {
  const status = c.req.query('status');
  const search = c.req.query('q');
  const channel = c.req.query('channel');
  const limit = Math.min(Number(c.req.query('limit') ?? 50), 200);

  let sql = `SELECT i.*,
              (SELECT COUNT(*) FROM escalations e WHERE e.inquiry_id = i.id) as escalation_count,
              (SELECT confidence FROM responses r WHERE r.inquiry_id = i.id ORDER BY r.id DESC LIMIT 1) as last_confidence
            FROM inquiries i WHERE 1=1`;
  const args: any[] = [];

  if (status) {
    sql += ' AND i.status = ?';
    args.push(status);
  }
  if (channel) {
    sql += ' AND i.channel = ?';
    args.push(channel);
  }
  if (search) {
    sql += ' AND i.question_text LIKE ?';
    args.push(`%${search}%`);
  }

  sql += ' ORDER BY i.id DESC LIMIT ?';
  args.push(limit);

  const { results } = await c.env.DB.prepare(sql).bind(...args).all();
  return c.json({ inquiries: results ?? [] });
});

// 대시보드 통계
api.get('/admin/stats', async (c) => {
  const total = await c.env.DB.prepare('SELECT COUNT(*) as c FROM inquiries').first<{ c: number }>();
  const answered = await c.env.DB.prepare(
    "SELECT COUNT(*) as c FROM inquiries WHERE status = 'answered'"
  ).first<{ c: number }>();
  const escalated = await c.env.DB.prepare(
    "SELECT COUNT(*) as c FROM inquiries WHERE status = 'escalated'"
  ).first<{ c: number }>();
  const failed = await c.env.DB.prepare(
    "SELECT COUNT(*) as c FROM inquiries WHERE status = 'failed'"
  ).first<{ c: number }>();
  const pendingEsc = await c.env.DB.prepare(
    "SELECT COUNT(*) as c FROM escalations WHERE status = 'pending'"
  ).first<{ c: number }>();
  const avgConf = await c.env.DB.prepare(
    "SELECT AVG(confidence) as c FROM responses WHERE source = 'gemini'"
  ).first<{ c: number }>();

  // 채널별
  const byChannel = await c.env.DB.prepare(
    'SELECT channel, COUNT(*) as cnt FROM inquiries GROUP BY channel'
  ).all();

  // 최근 7일 일자별
  const daily = await c.env.DB.prepare(
    `SELECT DATE(created_at) as d, COUNT(*) as cnt
     FROM inquiries
     WHERE created_at >= datetime('now', '-7 days')
     GROUP BY DATE(created_at) ORDER BY d ASC`
  ).all();

  const totalCnt = total?.c ?? 0;
  const answeredCnt = answered?.c ?? 0;
  const automationRate = totalCnt > 0 ? Math.round((answeredCnt / totalCnt) * 1000) / 10 : 0;

  return c.json({
    total: totalCnt,
    answered: answeredCnt,
    escalated: escalated?.c ?? 0,
    failed: failed?.c ?? 0,
    pending_escalations: pendingEsc?.c ?? 0,
    avg_confidence: avgConf?.c ? Math.round(avgConf.c * 100) / 100 : 0,
    automation_rate: automationRate,
    by_channel: byChannel.results ?? [],
    daily: daily.results ?? [],
  });
});

// 에스컬레이션 목록
api.get('/admin/escalations', async (c) => {
  const status = c.req.query('status');
  let sql = `SELECT e.*, i.question_text, i.customer_name, i.channel, u.display_name as agent_name
             FROM escalations e
             JOIN inquiries i ON i.id = e.inquiry_id
             LEFT JOIN users u ON u.id = e.assigned_agent_id
             WHERE 1=1`;
  const args: any[] = [];
  if (status) {
    sql += ' AND e.status = ?';
    args.push(status);
  }
  sql += ' ORDER BY e.id DESC LIMIT 100';
  const { results } = await c.env.DB.prepare(sql).bind(...args).all();
  return c.json({ escalations: results ?? [] });
});

// 에스컬레이션 인라인 답변 (상담원이 직접 답변 작성 → responses 저장 + 해결 처리)
api.post('/admin/escalations/:id/reply', async (c) => {
  const id = Number(c.req.param('id'));
  const body = await c.req.json<{
    answer_text: string;
    agent_id?: number;
    resolution_note?: string;
    close?: boolean; // true 면 escalation 을 resolved 로 마감 + inquiry 도 answered 로 갱신
  }>();

  if (!body.answer_text || body.answer_text.trim().length < 2) {
    return c.json({ error: '답변 내용을 2자 이상 입력해 주세요.' }, 400);
  }

  // 에스컬레이션과 연결된 inquiry 조회
  const esc = await c.env.DB.prepare(
    'SELECT id, inquiry_id, status FROM escalations WHERE id = ?'
  )
    .bind(id)
    .first<{ id: number; inquiry_id: number; status: string }>();
  if (!esc) return c.json({ error: 'Escalation not found' }, 404);

  const inquiryId = esc.inquiry_id;
  const close = body.close !== false; // 기본 true (바로 마감)

  // 1) 상담원 답변을 responses 테이블에 저장 (source = 'agent')
  const respResult = await c.env.DB.prepare(
    `INSERT INTO responses (inquiry_id, answer_text, source, confidence, model_name)
     VALUES (?, ?, 'agent', 1.0, 'human-agent')`
  )
    .bind(inquiryId, body.answer_text.trim())
    .run();
  const responseId = Number(respResult.meta.last_row_id);

  // 2) 에스컬레이션 상태 업데이트
  if (close) {
    await c.env.DB.prepare(
      `UPDATE escalations
       SET status = 'resolved',
           resolved_at = CURRENT_TIMESTAMP,
           assigned_agent_id = COALESCE(?, assigned_agent_id),
           resolution_note = COALESCE(?, resolution_note)
       WHERE id = ?`
    )
      .bind(body.agent_id ?? null, body.resolution_note ?? null, id)
      .run();

    // 3) 문의 상태도 answered 로 (상담원 답변 완료)
    await c.env.DB.prepare(
      "UPDATE inquiries SET status = 'answered' WHERE id = ?"
    )
      .bind(inquiryId)
      .run();
  } else {
    await c.env.DB.prepare(
      `UPDATE escalations
       SET status = 'in_progress',
           assigned_agent_id = COALESCE(?, assigned_agent_id),
           resolution_note = COALESCE(?, resolution_note)
       WHERE id = ?`
    )
      .bind(body.agent_id ?? null, body.resolution_note ?? null, id)
      .run();
  }

  // 4) 운영 로그
  await c.env.DB.prepare(
    `INSERT INTO operation_logs (inquiry_id, level, event, message, payload)
     VALUES (?, 'info', 'agent_reply', ?, ?)`
  )
    .bind(
      inquiryId,
      close ? '상담원 인라인 답변 - 에스컬레이션 마감' : '상담원 인라인 답변 - 진행중',
      JSON.stringify({ escalation_id: id, response_id: responseId, agent_id: body.agent_id ?? null })
    )
    .run();

  return c.json({
    ok: true,
    response_id: responseId,
    inquiry_id: inquiryId,
    escalation_status: close ? 'resolved' : 'in_progress',
  });
});

// 에스컬레이션 처리 (할당 / 해결)
api.patch('/admin/escalations/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const body = await c.req.json<{
    status?: 'pending' | 'in_progress' | 'resolved';
    assigned_agent_id?: number;
    resolution_note?: string;
  }>();

  const fields: string[] = [];
  const args: any[] = [];
  if (body.status) {
    fields.push('status = ?');
    args.push(body.status);
    if (body.status === 'resolved') {
      fields.push('resolved_at = CURRENT_TIMESTAMP');
    }
  }
  if (body.assigned_agent_id !== undefined) {
    fields.push('assigned_agent_id = ?');
    args.push(body.assigned_agent_id);
  }
  if (body.resolution_note !== undefined) {
    fields.push('resolution_note = ?');
    args.push(body.resolution_note);
  }
  if (fields.length === 0) return c.json({ error: 'No fields to update' }, 400);

  args.push(id);
  await c.env.DB.prepare(`UPDATE escalations SET ${fields.join(', ')} WHERE id = ?`)
    .bind(...args)
    .run();
  return c.json({ ok: true });
});

// =====================================================
// 문서 관리 (관리자) - SR-03
// =====================================================
api.get('/admin/documents', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, title, category, keywords, created_at, updated_at FROM documents ORDER BY id DESC'
  ).all();
  return c.json({ documents: results ?? [] });
});

api.get('/admin/documents/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const doc = await c.env.DB.prepare('SELECT * FROM documents WHERE id = ?').bind(id).first();
  if (!doc) return c.json({ error: 'Not found' }, 404);
  return c.json({ document: doc });
});

api.post('/admin/documents', async (c) => {
  const body = await c.req.json<{
    title: string;
    category?: string;
    content: string;
    keywords?: string;
  }>();
  if (!body.title || !body.content) return c.json({ error: '제목과 내용은 필수입니다.' }, 400);
  const r = await c.env.DB.prepare(
    'INSERT INTO documents (title, category, content, keywords) VALUES (?, ?, ?, ?)'
  )
    .bind(body.title, body.category ?? '', body.content, body.keywords ?? '')
    .run();
  return c.json({ id: r.meta.last_row_id });
});

api.put('/admin/documents/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const body = await c.req.json<{
    title: string;
    category?: string;
    content: string;
    keywords?: string;
  }>();
  await c.env.DB.prepare(
    'UPDATE documents SET title = ?, category = ?, content = ?, keywords = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  )
    .bind(body.title, body.category ?? '', body.content, body.keywords ?? '', id)
    .run();
  return c.json({ ok: true });
});

api.delete('/admin/documents/:id', async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM documents WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// =====================================================
// 운영 로그 조회
// =====================================================
api.get('/admin/logs', async (c) => {
  const level = c.req.query('level');
  const limit = Math.min(Number(c.req.query('limit') ?? 100), 500);
  let sql = 'SELECT * FROM operation_logs WHERE 1=1';
  const args: any[] = [];
  if (level) {
    sql += ' AND level = ?';
    args.push(level);
  }
  sql += ' ORDER BY id DESC LIMIT ?';
  args.push(limit);
  const { results } = await c.env.DB.prepare(sql).bind(...args).all();
  return c.json({ logs: results ?? [] });
});

// 헬스체크
api.get('/health', (c) =>
  c.json({
    ok: true,
    time: new Date().toISOString(),
    gemini_configured: !!c.env.GEMINI_API_KEY,
  })
);

export default api;
