// 관리자 콘솔 (FR-08, FR-10)

(function () {
  let currentUser = null;

  const loginScreen = document.getElementById('login-screen');
  const adminScreen = document.getElementById('admin-screen');
  const userInfoEl = document.getElementById('user-info');
  const logoutBtn = document.getElementById('logout-btn');
  const tabContent = document.getElementById('tab-content');
  const loginForm = document.getElementById('login-form');
  const loginError = document.getElementById('login-error');

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function statusBadge(status) {
    return `<span class="badge status-${status}">${esc(status)}</span>`;
  }

  function confBadge(conf) {
    if (conf == null) return '';
    const pct = Math.round(conf * 100);
    let cls = 'conf-low';
    if (pct >= 70) cls = 'conf-high';
    else if (pct >= 45) cls = 'conf-mid';
    return `<span class="badge ${cls}">${pct}%</span>`;
  }

  function fmtDate(s) {
    if (!s) return '-';
    const d = new Date(s + (s.includes('Z') ? '' : 'Z'));
    if (isNaN(d.getTime())) return s;
    return d.toLocaleString('ko-KR', { hour12: false });
  }

  // =========================
  // 로그인
  // =========================
  function tryRestoreSession() {
    const saved = localStorage.getItem('admin_user');
    if (saved) {
      try {
        currentUser = JSON.parse(saved);
        showAdmin();
      } catch (e) { /* ignore */ }
    }
  }

  function showAdmin() {
    loginScreen.classList.add('hidden');
    adminScreen.classList.remove('hidden');
    userInfoEl.textContent = `${currentUser.display_name} (${currentUser.role})`;
    logoutBtn.classList.remove('hidden');
    activateTab('dashboard');
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.classList.add('hidden');
    const fd = new FormData(loginForm);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: fd.get('username'), password: fd.get('password') })
      });
      const data = await res.json();
      if (!res.ok) {
        loginError.textContent = data.error || '로그인 실패';
        loginError.classList.remove('hidden');
        return;
      }
      currentUser = data.user;
      localStorage.setItem('admin_user', JSON.stringify(currentUser));
      showAdmin();
    } catch (err) {
      loginError.textContent = '네트워크 오류';
      loginError.classList.remove('hidden');
    }
  });

  logoutBtn.addEventListener('click', () => {
    localStorage.removeItem('admin_user');
    currentUser = null;
    location.reload();
  });

  // =========================
  // 탭
  // =========================
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });

  function activateTab(name) {
    document.querySelectorAll('.tab-btn').forEach(b => {
      b.classList.toggle('active-tab', b.dataset.tab === name);
    });
    if (name === 'dashboard') renderDashboard();
    else if (name === 'inquiries') renderInquiries();
    else if (name === 'escalations') renderEscalations();
    else if (name === 'documents') renderDocuments();
    else if (name === 'logs') renderLogs();
  }

  // =========================
  // 대시보드
  // =========================
  async function renderDashboard() {
    tabContent.innerHTML = '<div class="text-center py-10 text-slate-400"><i class="fas fa-spinner fa-spin"></i> 불러오는 중...</div>';
    try {
      const res = await fetch('/api/admin/stats');
      const s = await res.json();

      const dailyRows = (s.daily || []).map(r => `<tr><td>${esc(r.d)}</td><td class="text-right">${r.cnt}</td></tr>`).join('') || '<tr><td colspan="2" class="text-slate-400 text-center">데이터 없음</td></tr>';

      const channelRows = (s.by_channel || []).map(r => `<tr><td>${esc(r.channel)}</td><td class="text-right">${r.cnt}</td></tr>`).join('') || '<tr><td colspan="2" class="text-slate-400 text-center">데이터 없음</td></tr>';

      tabContent.innerHTML = `
        <div class="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4 mb-6">
          <div class="stat-card"><div class="flex justify-between"><div><div class="label">전체 문의</div><div class="value">${s.total}</div></div><i class="icon fas fa-inbox text-blue-500"></i></div></div>
          <div class="stat-card"><div class="flex justify-between"><div><div class="label">자동응대</div><div class="value">${s.answered}</div></div><i class="icon fas fa-check-circle text-green-500"></i></div></div>
          <div class="stat-card"><div class="flex justify-between"><div><div class="label">에스컬레이션</div><div class="value">${s.escalated}</div></div><i class="icon fas fa-user-tie text-orange-500"></i></div></div>
          <div class="stat-card"><div class="flex justify-between"><div><div class="label">실패</div><div class="value">${s.failed}</div></div><i class="icon fas fa-times-circle text-red-500"></i></div></div>
          <div class="stat-card"><div class="flex justify-between"><div><div class="label">자동화율</div><div class="value">${s.automation_rate}%</div></div><i class="icon fas fa-robot text-indigo-500"></i></div></div>
          <div class="stat-card"><div class="flex justify-between"><div><div class="label">평균 신뢰도</div><div class="value">${Math.round((s.avg_confidence || 0) * 100)}%</div></div><i class="icon fas fa-gauge-high text-purple-500"></i></div></div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="bg-white rounded-xl border border-slate-200 p-5">
            <h3 class="font-semibold mb-3"><i class="fas fa-calendar-day text-blue-500 mr-1"></i>최근 7일 문의 추이</h3>
            <table class="data-table">
              <thead><tr><th>날짜</th><th class="text-right">문의 수</th></tr></thead>
              <tbody>${dailyRows}</tbody>
            </table>
          </div>
          <div class="bg-white rounded-xl border border-slate-200 p-5">
            <h3 class="font-semibold mb-3"><i class="fas fa-share-nodes text-blue-500 mr-1"></i>채널별 문의</h3>
            <table class="data-table">
              <thead><tr><th>채널</th><th class="text-right">건수</th></tr></thead>
              <tbody>${channelRows}</tbody>
            </table>
          </div>
        </div>

        <div class="mt-4 bg-yellow-50 border border-yellow-200 rounded-lg p-3 text-sm text-yellow-800">
          <i class="fas fa-circle-info mr-1"></i>대기 중 에스컬레이션: <strong>${s.pending_escalations}</strong>건
        </div>
      `;
    } catch (err) {
      tabContent.innerHTML = `<div class="p-4 bg-red-50 border border-red-200 rounded text-red-700">통계 로드 실패: ${esc(err.message)}</div>`;
    }
  }

  // =========================
  // 문의 목록
  // =========================
  async function renderInquiries() {
    tabContent.innerHTML = `
      <div class="bg-white rounded-xl border border-slate-200 p-5">
        <div class="flex flex-wrap gap-2 mb-4">
          <input id="iq-search" placeholder="검색어..." class="px-3 py-2 border border-slate-300 rounded-lg text-sm flex-1 min-w-[200px]" />
          <select id="iq-status" class="px-3 py-2 border border-slate-300 rounded-lg text-sm">
            <option value="">전체 상태</option>
            <option value="answered">답변완료</option>
            <option value="escalated">이관됨</option>
            <option value="failed">실패</option>
            <option value="received">접수</option>
            <option value="analyzing">분석중</option>
          </select>
          <select id="iq-channel" class="px-3 py-2 border border-slate-300 rounded-lg text-sm">
            <option value="">전체 채널</option>
            <option value="chat">채팅</option>
            <option value="email">이메일</option>
            <option value="form">입력폼</option>
            <option value="web">웹</option>
          </select>
          <button id="iq-refresh" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm">
            <i class="fas fa-search mr-1"></i>조회
          </button>
        </div>
        <div id="iq-table"></div>
      </div>`;

    document.getElementById('iq-refresh').addEventListener('click', loadInquiries);
    document.getElementById('iq-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadInquiries(); });
    loadInquiries();
  }

  async function loadInquiries() {
    const q = document.getElementById('iq-search').value;
    const status = document.getElementById('iq-status').value;
    const channel = document.getElementById('iq-channel').value;
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (status) params.set('status', status);
    if (channel) params.set('channel', channel);

    const res = await fetch('/api/admin/inquiries?' + params);
    const data = await res.json();
    const list = data.inquiries || [];
    const tableEl = document.getElementById('iq-table');

    if (list.length === 0) {
      tableEl.innerHTML = '<div class="text-center py-8 text-slate-400">조회된 문의가 없습니다</div>';
      return;
    }

    tableEl.innerHTML = `
      <div class="overflow-x-auto">
      <table class="data-table">
        <thead><tr>
          <th>ID</th><th>채널</th><th>고객</th><th>문의 내용</th>
          <th>상태</th><th>신뢰도</th><th>이관</th><th>접수일시</th><th></th>
        </tr></thead>
        <tbody>
          ${list.map(i => `
            <tr>
              <td>#${i.id}</td>
              <td>${esc(i.channel)}</td>
              <td>${esc(i.customer_name || '-')}</td>
              <td class="max-w-md truncate" title="${esc(i.question_text)}">${esc(i.question_text)}</td>
              <td>${statusBadge(i.status)}</td>
              <td>${confBadge(i.last_confidence)}</td>
              <td>${i.escalation_count > 0 ? '<i class="fas fa-user-tie text-orange-500"></i>' : '-'}</td>
              <td class="text-xs text-slate-500">${fmtDate(i.created_at)}</td>
              <td><button class="iq-detail text-blue-600 hover:underline text-sm" data-id="${i.id}">상세</button></td>
            </tr>
          `).join('')}
        </tbody>
      </table></div>`;

    tableEl.querySelectorAll('.iq-detail').forEach(b => {
      b.addEventListener('click', () => showInquiryDetail(b.dataset.id));
    });
  }

  async function showInquiryDetail(id) {
    const res = await fetch('/api/admin/inquiries').catch(()=>null); // ensure authed; not strict
    const r = await fetch('/api/inquiries/' + id);
    const d = await r.json();
    if (!r.ok) { alert('조회 실패: ' + (d.error || '')); return; }

    const inq = d.inquiry;
    const ana = d.analysis;
    const responses = d.responses || [];
    const escs = d.escalations || [];

    const respHtml = responses.map(r => `
      <div class="border border-slate-200 rounded-lg p-3 mb-2 bg-slate-50">
        <div class="flex items-center gap-2 mb-1 text-xs">
          <span class="badge bg-slate-200 text-slate-700">${esc(r.source)}</span>
          ${confBadge(r.confidence)}
          <span class="text-slate-500">${esc(r.model_name || '')}</span>
          <span class="ml-auto text-slate-400">${fmtDate(r.created_at)}</span>
        </div>
        <div class="text-sm whitespace-pre-wrap">${esc(r.answer_text)}</div>
        ${(r.sources || []).length > 0 ? `
          <div class="mt-2 pt-2 border-t border-slate-200">
            <div class="text-xs text-slate-500 mb-1"><i class="fas fa-book mr-1"></i>근거 문서 ${r.sources.length}건</div>
            ${r.sources.map(s => `
              <div class="source-card mb-1">
                <div class="title">${esc(s.title)} <span class="text-slate-400">(유사도 ${Math.round(s.similarity_score*100)}%)</span></div>
                <div class="snippet">${esc(s.snippet)}</div>
              </div>`).join('')}
          </div>` : ''}
      </div>`).join('') || '<div class="text-slate-400 text-sm">생성된 응답 없음</div>';

    const escsHtml = escs.map(e => `
      <div class="border border-orange-200 bg-orange-50 rounded-lg p-3 mb-2">
        <div class="flex items-center gap-2 text-xs mb-1">
          ${statusBadge(e.status)}
          <span class="text-slate-700">사유: <strong>${esc(e.reason)}</strong></span>
          ${e.agent_name ? `<span class="text-slate-500">담당: ${esc(e.agent_name)}</span>` : ''}
          <span class="ml-auto text-slate-400">${fmtDate(e.created_at)}</span>
        </div>
        ${e.resolution_note ? `<div class="text-sm">${esc(e.resolution_note)}</div>` : ''}
      </div>`).join('') || '<div class="text-slate-400 text-sm">에스컬레이션 없음</div>';

    const html = `
      <div class="modal-overlay" id="modal">
        <div class="modal-box">
          <div class="p-5 border-b border-slate-200 flex items-center justify-between">
            <h3 class="text-lg font-bold">문의 상세 #${inq.id}</h3>
            <button id="modal-close" class="text-slate-400 hover:text-slate-700"><i class="fas fa-times"></i></button>
          </div>
          <div class="p-5 space-y-4">
            <div>
              <div class="text-xs text-slate-500 mb-1">고객 / 채널 / 상태</div>
              <div class="text-sm">${esc(inq.customer_name || '익명')} ${inq.customer_email ? `(${esc(inq.customer_email)})` : ''}
                · ${esc(inq.channel)} · ${statusBadge(inq.status)}</div>
              <div class="text-xs text-slate-400 mt-1">${fmtDate(inq.created_at)}</div>
            </div>
            <div>
              <div class="text-xs text-slate-500 mb-1">문의 내용</div>
              <div class="bg-blue-50 border border-blue-100 rounded p-3 text-sm whitespace-pre-wrap">${esc(inq.question_text)}</div>
            </div>
            ${ana ? `
            <div>
              <div class="text-xs text-slate-500 mb-1">질의 분석 결과</div>
              <div class="text-sm">의도: <strong>${esc(ana.intent)}</strong>
                · 신뢰도: ${confBadge(ana.confidence)}</div>
              <div class="text-xs text-slate-600 mt-1">키워드: ${esc(ana.keywords)}</div>
              <div class="text-xs text-slate-600">정규화 질의: ${esc(ana.normalized_query)}</div>
            </div>` : ''}
            <div>
              <div class="text-xs text-slate-500 mb-2">생성된 답변 (${responses.length}건)</div>
              ${respHtml}
            </div>
            <div>
              <div class="text-xs text-slate-500 mb-2">에스컬레이션 (${escs.length}건)</div>
              ${escsHtml}
            </div>
          </div>
        </div>
      </div>`;

    const wrap = document.createElement('div');
    wrap.innerHTML = html;
    document.body.appendChild(wrap);
    document.getElementById('modal-close').addEventListener('click', () => wrap.remove());
    document.getElementById('modal').addEventListener('click', (e) => {
      if (e.target.id === 'modal') wrap.remove();
    });
  }

  // =========================
  // 에스컬레이션
  // =========================
  async function renderEscalations() {
    tabContent.innerHTML = `
      <div class="bg-white rounded-xl border border-slate-200 p-5">
        <div class="flex flex-wrap gap-2 mb-4">
          <select id="es-status" class="px-3 py-2 border border-slate-300 rounded-lg text-sm">
            <option value="">전체 상태</option>
            <option value="pending">대기</option>
            <option value="in_progress">진행중</option>
            <option value="resolved">해결</option>
          </select>
          <button id="es-refresh" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm">
            <i class="fas fa-search mr-1"></i>조회
          </button>
        </div>
        <div id="es-table"></div>
      </div>`;
    document.getElementById('es-refresh').addEventListener('click', loadEscalations);
    loadEscalations();
  }

  async function loadEscalations() {
    const status = document.getElementById('es-status').value;
    const res = await fetch('/api/admin/escalations' + (status ? `?status=${status}` : ''));
    const data = await res.json();
    const list = data.escalations || [];
    const el = document.getElementById('es-table');

    if (list.length === 0) {
      el.innerHTML = '<div class="text-center py-8 text-slate-400">조회된 에스컬레이션이 없습니다</div>';
      return;
    }

    el.innerHTML = `
      <div class="overflow-x-auto">
      <table class="data-table">
        <thead><tr>
          <th>ID</th><th>문의 ID</th><th>고객</th><th>문의 내용</th>
          <th>사유</th><th>상태</th><th>담당</th><th>발생일시</th><th>처리</th>
        </tr></thead>
        <tbody>
          ${list.map(e => `
            <tr>
              <td>#${e.id}</td>
              <td><button class="text-blue-600 underline iq-link" data-id="${e.inquiry_id}">#${e.inquiry_id}</button></td>
              <td>${esc(e.customer_name || '-')}</td>
              <td class="max-w-sm truncate" title="${esc(e.question_text)}">${esc(e.question_text)}</td>
              <td><code class="text-xs">${esc(e.reason)}</code></td>
              <td>${statusBadge(e.status)}</td>
              <td>${esc(e.agent_name || '-')}</td>
              <td class="text-xs text-slate-500">${fmtDate(e.created_at)}</td>
              <td>
                <button class="es-act text-blue-600 hover:underline text-xs" data-id="${e.id}" data-status="${e.status}">처리</button>
              </td>
            </tr>`).join('')}
        </tbody>
      </table></div>`;

    el.querySelectorAll('.iq-link').forEach(b => b.addEventListener('click', () => showInquiryDetail(b.dataset.id)));
    el.querySelectorAll('.es-act').forEach(b => b.addEventListener('click', () => handleEscalation(b.dataset.id, b.dataset.status)));
  }

  async function handleEscalation(id, currentStatus) {
    const nextStatus = prompt(`현재 상태: ${currentStatus}\n변경할 상태를 입력하세요 (pending / in_progress / resolved):`, 'in_progress');
    if (!nextStatus) return;
    if (!['pending', 'in_progress', 'resolved'].includes(nextStatus)) {
      alert('유효하지 않은 상태입니다.');
      return;
    }
    const note = prompt('처리 메모 (선택):', '') || '';

    const payload = { status: nextStatus };
    if (currentUser && currentUser.role !== 'customer') {
      payload.assigned_agent_id = currentUser.id;
    }
    if (note) payload.resolution_note = note;

    const res = await fetch('/api/admin/escalations/' + id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      loadEscalations();
    } else {
      alert('처리 실패');
    }
  }

  // =========================
  // 지식베이스 (문서)
  // =========================
  async function renderDocuments() {
    tabContent.innerHTML = `
      <div class="bg-white rounded-xl border border-slate-200 p-5">
        <div class="flex justify-between items-center mb-4">
          <h3 class="font-semibold"><i class="fas fa-book mr-1 text-blue-500"></i>지식베이스 문서 (RAG 검색 대상)</h3>
          <button id="doc-add" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm">
            <i class="fas fa-plus mr-1"></i>새 문서
          </button>
        </div>
        <div id="doc-table"></div>
      </div>`;
    document.getElementById('doc-add').addEventListener('click', () => showDocForm(null));
    loadDocuments();
  }

  async function loadDocuments() {
    const res = await fetch('/api/admin/documents');
    const data = await res.json();
    const list = data.documents || [];
    const el = document.getElementById('doc-table');
    if (list.length === 0) {
      el.innerHTML = '<div class="text-center py-8 text-slate-400">등록된 문서가 없습니다</div>';
      return;
    }
    el.innerHTML = `
      <div class="overflow-x-auto">
      <table class="data-table">
        <thead><tr><th>ID</th><th>제목</th><th>카테고리</th><th>키워드</th><th>수정일</th><th></th></tr></thead>
        <tbody>
          ${list.map(d => `
            <tr>
              <td>#${d.id}</td>
              <td class="font-medium">${esc(d.title)}</td>
              <td>${esc(d.category || '-')}</td>
              <td class="text-xs text-slate-500">${esc(d.keywords || '-')}</td>
              <td class="text-xs text-slate-500">${fmtDate(d.updated_at)}</td>
              <td>
                <button class="doc-edit text-blue-600 hover:underline text-xs mr-2" data-id="${d.id}">수정</button>
                <button class="doc-del text-red-600 hover:underline text-xs" data-id="${d.id}">삭제</button>
              </td>
            </tr>`).join('')}
        </tbody>
      </table></div>`;

    el.querySelectorAll('.doc-edit').forEach(b => b.addEventListener('click', () => showDocForm(b.dataset.id)));
    el.querySelectorAll('.doc-del').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('정말 삭제하시겠습니까?')) return;
      await fetch('/api/admin/documents/' + b.dataset.id, { method: 'DELETE' });
      loadDocuments();
    }));
  }

  async function showDocForm(id) {
    let doc = { title: '', category: '', content: '', keywords: '' };
    if (id) {
      const r = await fetch('/api/admin/documents/' + id);
      const d = await r.json();
      doc = d.document;
    }
    const html = `
      <div class="modal-overlay" id="modal">
        <div class="modal-box">
          <div class="p-5 border-b border-slate-200 flex items-center justify-between">
            <h3 class="text-lg font-bold">${id ? '문서 수정' : '새 문서 추가'}</h3>
            <button id="modal-close" class="text-slate-400 hover:text-slate-700"><i class="fas fa-times"></i></button>
          </div>
          <form id="doc-form" class="p-5 space-y-3">
            <div><label class="block text-sm font-medium mb-1">제목</label>
              <input name="title" required value="${esc(doc.title)}" class="w-full px-3 py-2 border border-slate-300 rounded" /></div>
            <div><label class="block text-sm font-medium mb-1">카테고리</label>
              <input name="category" value="${esc(doc.category || '')}" class="w-full px-3 py-2 border border-slate-300 rounded" /></div>
            <div><label class="block text-sm font-medium mb-1">키워드 (콤마 구분)</label>
              <input name="keywords" value="${esc(doc.keywords || '')}" class="w-full px-3 py-2 border border-slate-300 rounded" /></div>
            <div><label class="block text-sm font-medium mb-1">내용</label>
              <textarea name="content" required rows="10" class="w-full px-3 py-2 border border-slate-300 rounded">${esc(doc.content)}</textarea></div>
            <div class="flex gap-2 justify-end">
              <button type="button" id="modal-close2" class="px-4 py-2 border border-slate-300 rounded">취소</button>
              <button type="submit" class="px-4 py-2 bg-blue-600 text-white rounded">${id ? '저장' : '추가'}</button>
            </div>
          </form>
        </div>
      </div>`;
    const wrap = document.createElement('div');
    wrap.innerHTML = html;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.querySelector('#modal-close').addEventListener('click', close);
    wrap.querySelector('#modal-close2').addEventListener('click', close);

    wrap.querySelector('#doc-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = {
        title: fd.get('title'),
        category: fd.get('category'),
        keywords: fd.get('keywords'),
        content: fd.get('content')
      };
      const url = id ? '/api/admin/documents/' + id : '/api/admin/documents';
      const method = id ? 'PUT' : 'POST';
      const r = await fetch(url, {
        method, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (r.ok) { close(); loadDocuments(); }
      else alert('저장 실패');
    });
  }

  // =========================
  // 운영 로그
  // =========================
  async function renderLogs() {
    tabContent.innerHTML = `
      <div class="bg-white rounded-xl border border-slate-200 p-5">
        <div class="flex flex-wrap gap-2 mb-4">
          <select id="log-level" class="px-3 py-2 border border-slate-300 rounded-lg text-sm">
            <option value="">전체 레벨</option>
            <option value="info">info</option>
            <option value="warn">warn</option>
            <option value="error">error</option>
          </select>
          <button id="log-refresh" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm">
            <i class="fas fa-search mr-1"></i>조회
          </button>
        </div>
        <div id="log-table"></div>
      </div>`;
    document.getElementById('log-refresh').addEventListener('click', loadLogs);
    loadLogs();
  }

  async function loadLogs() {
    const level = document.getElementById('log-level').value;
    const res = await fetch('/api/admin/logs' + (level ? `?level=${level}` : ''));
    const data = await res.json();
    const list = data.logs || [];
    const el = document.getElementById('log-table');
    if (list.length === 0) {
      el.innerHTML = '<div class="text-center py-8 text-slate-400">로그가 없습니다</div>';
      return;
    }
    el.innerHTML = `
      <div class="overflow-x-auto">
      <table class="data-table">
        <thead><tr><th>ID</th><th>일시</th><th>레벨</th><th>이벤트</th><th>문의ID</th><th>메시지</th></tr></thead>
        <tbody>
          ${list.map(l => `
            <tr>
              <td>#${l.id}</td>
              <td class="text-xs text-slate-500">${fmtDate(l.created_at)}</td>
              <td><span class="badge ${l.level === 'error' ? 'status-failed' : l.level === 'warn' ? 'status-pending' : 'status-received'}">${esc(l.level)}</span></td>
              <td><code class="text-xs">${esc(l.event)}</code></td>
              <td>${l.inquiry_id ? '#' + l.inquiry_id : '-'}</td>
              <td class="text-xs">${esc(l.message || '')}</td>
            </tr>`).join('')}
        </tbody>
      </table></div>`;
  }

  // 시작
  tryRestoreSession();
})();
