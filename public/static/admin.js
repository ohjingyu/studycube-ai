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

  // =========================
  // 상태 메타 (한글 라벨 + 아이콘 + 설명 + 색상)
  // =========================
  const INQUIRY_STATUS_META = {
    received:   { label: '접수됨',   icon: 'fa-inbox',         desc: '문의가 접수되었으며 처리를 대기 중입니다.' },
    analyzing:  { label: '분석중',   icon: 'fa-magnifying-glass-chart', desc: 'AI가 질의 의도와 키워드를 분석 중입니다.' },
    answered:   { label: '답변완료', icon: 'fa-circle-check',  desc: 'AI 또는 상담원이 답변을 완료했습니다.' },
    escalated:  { label: '상담원 이관', icon: 'fa-user-tie',   desc: '신뢰도 부족 또는 정책으로 상담원에게 이관되었습니다.' },
    failed:     { label: '실패',     icon: 'fa-circle-xmark',  desc: '답변 생성에 실패했습니다. 관리자가 확인해야 합니다.' },
  };

  const ESCALATION_STATUS_META = {
    pending:     { label: '대기',   icon: 'fa-hourglass-half', desc: '아직 담당자가 처리하지 않은 상태입니다.' },
    in_progress: { label: '진행중', icon: 'fa-spinner',        desc: '담당 상담원이 처리 중입니다.' },
    resolved:    { label: '해결됨', icon: 'fa-circle-check',   desc: '답변이 완료되어 마감된 건입니다.' },
  };

  const REASON_META = {
    low_confidence:  { label: '신뢰도 낮음', icon: 'fa-gauge-low',     hint: 'AI 답변 신뢰도가 45% 미만이라 자동 이관되었습니다.' },
    policy_block:    { label: '정책 이관',   icon: 'fa-shield-halved', hint: '민감/분쟁성 키워드가 감지되어 자동 차단되었습니다.' },
    model_failure:   { label: '모델 실패',   icon: 'fa-triangle-exclamation', hint: 'AI 답변 생성에 실패하여 상담원이 응대해야 합니다.' },
    manual:          { label: '수동 이관',   icon: 'fa-hand',          hint: '상담원이 직접 등록한 이관 건입니다.' },
  };

  const SOURCE_META = {
    gemini:       { label: 'AI(Gemini)',  icon: 'fa-robot',         color: 'bg-indigo-100 text-indigo-700' },
    faq_template: { label: 'FAQ 템플릿',  icon: 'fa-clipboard-list', color: 'bg-slate-200 text-slate-700' },
    agent:        { label: '상담원 답변', icon: 'fa-user-tie',      color: 'bg-emerald-100 text-emerald-700' },
  };

  function inquiryStatusBadge(status) {
    const m = INQUIRY_STATUS_META[status] || { label: status, icon: 'fa-circle', desc: '' };
    return `<span class="badge status-${status}" title="${esc(m.desc)}"><i class="fas ${m.icon} mr-1"></i>${esc(m.label)}</span>`;
  }

  function escalationStatusBadge(status) {
    const m = ESCALATION_STATUS_META[status] || { label: status, icon: 'fa-circle', desc: '' };
    return `<span class="badge status-${status}" title="${esc(m.desc)}"><i class="fas ${m.icon} mr-1"></i>${esc(m.label)}</span>`;
  }

  function reasonBadge(reason) {
    const m = REASON_META[reason] || { label: reason || '-', icon: 'fa-circle-info', hint: '' };
    return `<span class="badge bg-orange-100 text-orange-800" title="${esc(m.hint)}"><i class="fas ${m.icon} mr-1"></i>${esc(m.label)}</span>`;
  }

  function sourceBadge(source) {
    const m = SOURCE_META[source] || { label: source || '-', icon: 'fa-circle', color: 'bg-slate-200 text-slate-700' };
    return `<span class="badge ${m.color}"><i class="fas ${m.icon} mr-1"></i>${esc(m.label)}</span>`;
  }

  function confBadge(conf) {
    if (conf == null) return '<span class="text-slate-300 text-xs">-</span>';
    const pct = Math.round(conf * 100);
    let cls = 'conf-low';
    let label = '낮음';
    let icon = 'fa-gauge-low';
    if (pct >= 70) { cls = 'conf-high'; label = '높음'; icon = 'fa-gauge-high'; }
    else if (pct >= 45) { cls = 'conf-mid'; label = '보통'; icon = 'fa-gauge'; }
    return `<span class="badge ${cls}" title="신뢰도 ${pct}% (${label})"><i class="fas ${icon} mr-1"></i>${pct}% · ${label}</span>`;
  }

  function fmtDate(s) {
    if (!s) return '-';
    const d = new Date(s + (s.includes('Z') ? '' : 'Z'));
    if (isNaN(d.getTime())) return s;
    return d.toLocaleString('ko-KR', { hour12: false });
  }

  function timeAgo(s) {
    if (!s) return '';
    const d = new Date(s + (s.includes('Z') ? '' : 'Z'));
    if (isNaN(d.getTime())) return '';
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return '방금 전';
    if (diff < 3600) return Math.floor(diff / 60) + '분 전';
    if (diff < 86400) return Math.floor(diff / 3600) + '시간 전';
    return Math.floor(diff / 86400) + '일 전';
  }

  function channelLabel(ch) {
    const map = { chat: '채팅', email: '이메일', form: '입력폼', web: '웹' };
    return map[ch] || ch || '-';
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

      const channelRows = (s.by_channel || []).map(r => `<tr><td>${channelLabel(r.channel)}</td><td class="text-right">${r.cnt}</td></tr>`).join('') || '<tr><td colspan="2" class="text-slate-400 text-center">데이터 없음</td></tr>';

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
          ${s.pending_escalations > 0 ? '<button class="ml-2 text-blue-600 underline" onclick="document.querySelector(\'[data-tab=escalations]\').click()">바로 처리하기 →</button>' : ''}
        </div>
      `;
    } catch (err) {
      tabContent.innerHTML = `<div class="p-4 bg-red-50 border border-red-200 rounded text-red-700">통계 로드 실패: ${esc(err.message)}</div>`;
    }
  }

  // =========================
  // 문의 목록 (상태 표시 강화 + 행 클릭으로 상세)
  // =========================
  async function renderInquiries() {
    tabContent.innerHTML = `
      <div class="bg-white rounded-xl border border-slate-200 p-5">
        <div class="mb-3">
          <h3 class="font-semibold text-slate-800 mb-1">
            <i class="fas fa-inbox text-blue-500 mr-1"></i>문의 목록
          </h3>
          <p class="text-xs text-slate-500">상태 배지에 마우스를 올리면 의미를 확인할 수 있습니다. 행 또는 [상세] 버튼을 클릭해 답변/근거 문서를 확인하세요.</p>
        </div>

        <!-- 상태 범례 -->
        <div class="flex flex-wrap gap-2 mb-4 text-xs">
          ${Object.keys(INQUIRY_STATUS_META).map(k => `
            <span class="inline-flex items-center gap-1 text-slate-600">
              ${inquiryStatusBadge(k)}
              <span class="text-slate-400">${esc(INQUIRY_STATUS_META[k].desc)}</span>
            </span>
          `).join('<span class="text-slate-300">·</span>')}
        </div>

        <div class="flex flex-wrap gap-2 mb-4">
          <input id="iq-search" placeholder="검색어 (문의 내용에서 찾기)" class="px-3 py-2 border border-slate-300 rounded-lg text-sm flex-1 min-w-[200px]" />
          <select id="iq-status" class="px-3 py-2 border border-slate-300 rounded-lg text-sm">
            <option value="">전체 상태</option>
            ${Object.keys(INQUIRY_STATUS_META).map(k => `<option value="${k}">${INQUIRY_STATUS_META[k].label}</option>`).join('')}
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
        <div id="iq-summary" class="text-xs text-slate-500 mb-2"></div>
        <div id="iq-table"></div>
      </div>`;

    document.getElementById('iq-refresh').addEventListener('click', loadInquiries);
    document.getElementById('iq-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadInquiries(); });
    document.getElementById('iq-status').addEventListener('change', loadInquiries);
    document.getElementById('iq-channel').addEventListener('change', loadInquiries);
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

    const summaryEl = document.getElementById('iq-summary');
    const tableEl = document.getElementById('iq-table');
    tableEl.innerHTML = '<div class="text-center py-6 text-slate-400"><i class="fas fa-spinner fa-spin"></i> 불러오는 중...</div>';

    const res = await fetch('/api/admin/inquiries?' + params);
    const data = await res.json();
    const list = data.inquiries || [];

    // 상태별 카운트 요약
    const counts = list.reduce((m, i) => { m[i.status] = (m[i.status] || 0) + 1; return m; }, {});
    const summary = Object.keys(counts).map(k =>
      `<span class="mr-3">${inquiryStatusBadge(k)} ${counts[k]}건</span>`
    ).join('');
    summaryEl.innerHTML = list.length > 0
      ? `총 <strong>${list.length}</strong>건 · ${summary}`
      : '';

    if (list.length === 0) {
      tableEl.innerHTML = '<div class="text-center py-8 text-slate-400">조회된 문의가 없습니다</div>';
      return;
    }

    tableEl.innerHTML = `
      <div class="overflow-x-auto">
      <table class="data-table">
        <thead><tr>
          <th>ID</th><th>채널</th><th>고객</th><th>문의 내용</th>
          <th class="nowrap">상태</th><th class="nowrap">신뢰도</th><th class="nowrap">이관</th>
          <th>접수일시</th><th></th>
        </tr></thead>
        <tbody>
          ${list.map(i => {
            const escFlag = i.escalation_count > 0;
            return `
            <tr class="iq-row cursor-pointer" data-id="${i.id}">
              <td class="font-mono text-xs">#${i.id}</td>
              <td><span class="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700">${esc(channelLabel(i.channel))}</span></td>
              <td>${esc(i.customer_name || '익명')}${i.customer_email ? `<div class="text-xs text-slate-400">${esc(i.customer_email)}</div>` : ''}</td>
              <td class="max-w-md"><div class="truncate" title="${esc(i.question_text)}">${esc(i.question_text)}</div></td>
              <td class="nowrap">${inquiryStatusBadge(i.status)}</td>
              <td class="nowrap">${confBadge(i.last_confidence)}</td>
              <td class="text-center">${escFlag ? `<span title="에스컬레이션 ${i.escalation_count}건"><i class="fas fa-user-tie text-orange-500"></i> ${i.escalation_count}</span>` : '<span class="text-slate-300">-</span>'}</td>
              <td class="text-xs text-slate-500">
                <div>${fmtDate(i.created_at)}</div>
                <div class="text-slate-400">${timeAgo(i.created_at)}</div>
              </td>
              <td><button class="iq-detail px-2 py-1 text-blue-600 hover:bg-blue-50 rounded text-xs" data-id="${i.id}">상세 ▸</button></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>`;

    // 행 전체 클릭 → 상세 (단, 버튼 클릭은 이벤트 버블링 막음)
    tableEl.querySelectorAll('.iq-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        showInquiryDetail(row.dataset.id);
      });
    });
    tableEl.querySelectorAll('.iq-detail').forEach(b => {
      b.addEventListener('click', (e) => { e.stopPropagation(); showInquiryDetail(b.dataset.id); });
    });
  }

  async function showInquiryDetail(id) {
    const r = await fetch('/api/inquiries/' + id);
    const d = await r.json();
    if (!r.ok) { alert('조회 실패: ' + (d.error || '')); return; }

    const inq = d.inquiry;
    const ana = d.analysis;
    const responses = d.responses || [];
    const escs = d.escalations || [];

    const respHtml = responses.map(r => `
      <div class="border border-slate-200 rounded-lg p-3 mb-2 bg-slate-50">
        <div class="flex items-center gap-2 mb-1 text-xs flex-wrap">
          ${sourceBadge(r.source)}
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
        <div class="flex items-center gap-2 text-xs mb-1 flex-wrap">
          ${escalationStatusBadge(e.status)}
          ${reasonBadge(e.reason)}
          ${e.agent_name ? `<span class="text-slate-500"><i class="fas fa-user mr-1"></i>${esc(e.agent_name)}</span>` : ''}
          <span class="ml-auto text-slate-400">${fmtDate(e.created_at)}</span>
        </div>
        ${e.resolution_note ? `<div class="text-sm bg-white p-2 rounded border border-orange-100 mt-1">${esc(e.resolution_note)}</div>` : ''}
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
              <div class="text-sm flex items-center gap-2 flex-wrap">
                <span>${esc(inq.customer_name || '익명')} ${inq.customer_email ? `(${esc(inq.customer_email)})` : ''}</span>
                <span class="text-slate-400">·</span>
                <span class="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700">${channelLabel(inq.channel)}</span>
                ${inquiryStatusBadge(inq.status)}
              </div>
              <div class="text-xs text-slate-400 mt-1">${fmtDate(inq.created_at)} (${timeAgo(inq.created_at)})</div>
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
  // 에스컬레이션 - 카드형 + 인라인 답변
  // =========================
  async function renderEscalations() {
    tabContent.innerHTML = `
      <div class="bg-white rounded-xl border border-slate-200 p-5">
        <div class="mb-3">
          <h3 class="font-semibold text-slate-800 mb-1">
            <i class="fas fa-user-tie text-orange-500 mr-1"></i>에스컬레이션 처리
          </h3>
          <p class="text-xs text-slate-500">각 카드에서 바로 답변을 작성·전송할 수 있습니다. [답변 전송 후 마감]을 누르면 응답이 저장되고 상태가 ‘해결됨’으로 자동 변경됩니다.</p>
        </div>

        <!-- 상태 범례 -->
        <div class="flex flex-wrap gap-3 mb-4 text-xs items-center">
          ${Object.keys(ESCALATION_STATUS_META).map(k => `
            <span class="inline-flex items-center gap-1">
              ${escalationStatusBadge(k)}
              <span class="text-slate-400">${esc(ESCALATION_STATUS_META[k].desc)}</span>
            </span>
          `).join('')}
        </div>

        <div class="flex flex-wrap gap-2 mb-4">
          <select id="es-status" class="px-3 py-2 border border-slate-300 rounded-lg text-sm">
            <option value="pending">대기 (기본)</option>
            <option value="in_progress">진행중</option>
            <option value="resolved">해결됨</option>
            <option value="">전체</option>
          </select>
          <button id="es-refresh" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm">
            <i class="fas fa-rotate mr-1"></i>새로고침
          </button>
        </div>
        <div id="es-summary" class="text-xs text-slate-500 mb-2"></div>
        <div id="es-list"></div>
      </div>`;
    document.getElementById('es-refresh').addEventListener('click', loadEscalations);
    document.getElementById('es-status').addEventListener('change', loadEscalations);
    loadEscalations();
  }

  async function loadEscalations() {
    const status = document.getElementById('es-status').value;
    const summaryEl = document.getElementById('es-summary');
    const el = document.getElementById('es-list');
    el.innerHTML = '<div class="text-center py-6 text-slate-400"><i class="fas fa-spinner fa-spin"></i> 불러오는 중...</div>';

    const res = await fetch('/api/admin/escalations' + (status ? `?status=${status}` : ''));
    const data = await res.json();
    const list = data.escalations || [];

    // 답변 시점 비교를 위해 상세 응답을 함께 가져오기 (병렬)
    const detailMap = {};
    await Promise.all(list.map(async (e) => {
      try {
        const r = await fetch('/api/inquiries/' + e.inquiry_id);
        if (r.ok) detailMap[e.inquiry_id] = await r.json();
      } catch (_) {}
    }));

    const counts = list.reduce((m, e) => { m[e.status] = (m[e.status] || 0) + 1; return m; }, {});
    summaryEl.innerHTML = list.length > 0
      ? `총 <strong>${list.length}</strong>건 · ${Object.keys(counts).map(k => `${escalationStatusBadge(k)} ${counts[k]}건`).join(' &nbsp; ')}`
      : '';

    if (list.length === 0) {
      el.innerHTML = '<div class="text-center py-12 text-slate-400"><i class="fas fa-circle-check text-4xl mb-2 text-emerald-300"></i><div>처리할 에스컬레이션이 없습니다 🎉</div></div>';
      return;
    }

    el.innerHTML = list.map(e => renderEscalationCard(e, detailMap[e.inquiry_id])).join('');

    // 이벤트 바인딩
    el.querySelectorAll('.es-card').forEach(card => bindEscalationCard(card));
  }

  function renderEscalationCard(e, detail) {
    const inq = detail?.inquiry;
    const responses = detail?.responses || [];
    // AI가 만든 마지막 답변 (참고용)
    const aiResp = responses.filter(r => r.source === 'gemini' || r.source === 'faq_template').slice(-1)[0];
    const agentResp = responses.find(r => r.source === 'agent');
    const isResolved = e.status === 'resolved';

    const aiSection = aiResp ? `
      <details class="mt-2 bg-slate-50 border border-slate-200 rounded p-2">
        <summary class="cursor-pointer text-xs text-slate-600 flex items-center gap-2">
          ${sourceBadge(aiResp.source)} ${confBadge(aiResp.confidence)}
          <span>AI가 제안한 답변 보기 (참고용)</span>
        </summary>
        <div class="mt-2 text-xs whitespace-pre-wrap text-slate-700 bg-white p-2 rounded border border-slate-200">${esc(aiResp.answer_text)}</div>
        <button class="es-copy-ai mt-2 text-xs text-blue-600 hover:underline">
          <i class="fas fa-clone mr-1"></i>이 답변을 답변창에 채우기
        </button>
      </details>
    ` : '';

    const agentSection = agentResp ? `
      <div class="mt-2 bg-emerald-50 border border-emerald-200 rounded p-2 text-xs">
        ${sourceBadge('agent')} <span class="text-slate-500 ml-1">${fmtDate(agentResp.created_at)}</span>
        <div class="mt-1 whitespace-pre-wrap text-slate-800">${esc(agentResp.answer_text)}</div>
      </div>
    ` : '';

    const replyForm = !isResolved ? `
      <div class="mt-3 border-t border-slate-200 pt-3">
        <label class="block text-xs font-semibold text-slate-700 mb-1">
          <i class="fas fa-reply text-blue-500 mr-1"></i>상담원 답변 작성
        </label>
        <textarea class="es-answer w-full px-3 py-2 border border-slate-300 rounded text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          rows="4" placeholder="고객님께 전달할 답변을 작성해 주세요. (Ctrl+Enter 로 즉시 전송 후 마감)"></textarea>
        <input type="text" class="es-note mt-2 w-full px-3 py-1.5 border border-slate-200 rounded text-xs"
          placeholder="처리 메모 (내부용, 선택)" />
        <div class="mt-2 flex flex-wrap gap-2 items-center">
          <button class="es-send-close px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-sm">
            <i class="fas fa-paper-plane mr-1"></i>답변 전송 후 마감
          </button>
          <button class="es-send-progress px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-sm">
            <i class="fas fa-floppy-disk mr-1"></i>임시저장 (진행중)
          </button>
          <button class="es-mark-pending px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded text-sm">
            <i class="fas fa-rotate-left mr-1"></i>대기로 되돌림
          </button>
          <span class="es-msg ml-auto text-xs"></span>
        </div>
      </div>
    ` : `
      <div class="mt-3 border-t border-slate-200 pt-3 text-xs text-emerald-700">
        <i class="fas fa-circle-check mr-1"></i>이미 마감된 건입니다.
        ${e.resolved_at ? `<span class="text-slate-500">(${fmtDate(e.resolved_at)})</span>` : ''}
        ${e.resolution_note ? `<div class="mt-1 text-slate-700 bg-emerald-50 p-2 rounded border border-emerald-100">${esc(e.resolution_note)}</div>` : ''}
      </div>
    `;

    return `
      <div class="es-card border border-slate-200 rounded-xl bg-white p-4 mb-3" data-esc-id="${e.id}" data-inq-id="${e.inquiry_id}">
        <div class="flex flex-wrap items-center gap-2 mb-2">
          <span class="font-mono text-xs text-slate-400">#${e.id}</span>
          ${escalationStatusBadge(e.status)}
          ${reasonBadge(e.reason)}
          <span class="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700">${channelLabel(e.channel)}</span>
          <span class="text-sm text-slate-700">${esc(e.customer_name || '익명')}</span>
          ${inq?.customer_email ? `<span class="text-xs text-slate-400">${esc(inq.customer_email)}</span>` : ''}
          ${e.agent_name ? `<span class="text-xs text-slate-500"><i class="fas fa-user mr-1"></i>${esc(e.agent_name)}</span>` : ''}
          <span class="ml-auto text-xs text-slate-400" title="${fmtDate(e.created_at)}">${timeAgo(e.created_at)}</span>
        </div>

        <div class="bg-blue-50 border border-blue-100 rounded p-3 text-sm whitespace-pre-wrap mb-2">
          <div class="text-xs text-slate-500 mb-1">
            <i class="fas fa-message mr-1"></i>고객 문의 내용
            <button class="es-detail ml-2 text-blue-600 hover:underline" data-id="${e.inquiry_id}">전체 상세 ▸</button>
          </div>
          ${esc(e.question_text)}
        </div>

        ${aiSection}
        ${agentSection}
        ${replyForm}
      </div>
    `;
  }

  function bindEscalationCard(card) {
    const escId = card.dataset.escId;
    const answerEl = card.querySelector('.es-answer');
    const noteEl = card.querySelector('.es-note');
    const msgEl = card.querySelector('.es-msg');
    const detailBtn = card.querySelector('.es-detail');
    const copyBtn = card.querySelector('.es-copy-ai');
    const sendCloseBtn = card.querySelector('.es-send-close');
    const sendProgressBtn = card.querySelector('.es-send-progress');
    const markPendingBtn = card.querySelector('.es-mark-pending');

    if (detailBtn) {
      detailBtn.addEventListener('click', () => showInquiryDetail(detailBtn.dataset.id));
    }

    if (copyBtn && answerEl) {
      copyBtn.addEventListener('click', () => {
        const aiText = card.querySelector('details .text-slate-700')?.textContent || '';
        if (aiText.trim()) {
          answerEl.value = aiText.trim();
          answerEl.focus();
        }
      });
    }

    async function sendReply(close) {
      if (!answerEl) return;
      const text = (answerEl.value || '').trim();
      if (text.length < 2) {
        msgEl.textContent = '답변 내용을 입력해 주세요.';
        msgEl.className = 'es-msg ml-auto text-xs text-red-500';
        answerEl.focus();
        return;
      }
      const note = (noteEl?.value || '').trim();
      msgEl.textContent = '전송 중...';
      msgEl.className = 'es-msg ml-auto text-xs text-slate-500';
      sendCloseBtn.disabled = true;
      sendProgressBtn.disabled = true;

      try {
        const res = await fetch('/api/admin/escalations/' + escId + '/reply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            answer_text: text,
            agent_id: currentUser?.id,
            resolution_note: note || undefined,
            close,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          msgEl.textContent = '실패: ' + (data.error || '');
          msgEl.className = 'es-msg ml-auto text-xs text-red-500';
          return;
        }
        msgEl.textContent = close ? '답변 전송 후 마감되었습니다.' : '임시 저장되었습니다.';
        msgEl.className = 'es-msg ml-auto text-xs text-emerald-600';
        // 0.6초 후 목록 다시 로드
        setTimeout(loadEscalations, 600);
      } catch (err) {
        msgEl.textContent = '네트워크 오류';
        msgEl.className = 'es-msg ml-auto text-xs text-red-500';
      } finally {
        sendCloseBtn.disabled = false;
        sendProgressBtn.disabled = false;
      }
    }

    if (sendCloseBtn) sendCloseBtn.addEventListener('click', () => sendReply(true));
    if (sendProgressBtn) sendProgressBtn.addEventListener('click', () => sendReply(false));

    // Ctrl/Cmd + Enter → 전송 후 마감
    if (answerEl) {
      answerEl.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          sendReply(true);
        }
      });
    }

    if (markPendingBtn) {
      markPendingBtn.addEventListener('click', async () => {
        if (!confirm('이 건을 다시 [대기]로 되돌리시겠습니까?')) return;
        await fetch('/api/admin/escalations/' + escId, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'pending' }),
        });
        loadEscalations();
      });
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
