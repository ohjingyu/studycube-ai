// 고객 채팅 화면 (FR-01 채팅 채널)

(function () {
  const messagesEl = document.getElementById('chat-messages');
  const formEl = document.getElementById('chat-form');
  const inputEl = document.getElementById('chat-input');
  const resetBtn = document.getElementById('reset-session');

  // 세션 ID (브라우저 단위)
  let sessionId = localStorage.getItem('chat_session_id');
  if (!sessionId) {
    sessionId = 'sess_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    localStorage.setItem('chat_session_id', sessionId);
  }

  function escape(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function confidenceBadge(conf) {
    const pct = Math.round(conf * 100);
    let cls = 'conf-low';
    if (pct >= 70) cls = 'conf-high';
    else if (pct >= 45) cls = 'conf-mid';
    return `<span class="badge ${cls}">신뢰도 ${pct}%</span>`;
  }

  function appendUser(text) {
    const div = document.createElement('div');
    div.className = 'msg-user';
    div.innerHTML = `<div class="bubble">${escape(text)}</div>`;
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function appendBotPlaceholder() {
    const div = document.createElement('div');
    div.className = 'msg-bot';
    div.innerHTML = `
      <div class="avatar"><i class="fas fa-robot"></i></div>
      <div>
        <div class="bubble">
          <span class="dots"><span></span><span></span><span></span></span>
          분석 중입니다...
        </div>
      </div>`;
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return div;
  }

  function renderBotResult(target, data) {
    const sourceLabel = {
      gemini: 'Gemini AI',
      faq_template: 'FAQ 템플릿',
      agent: '상담원 이관'
    }[data.source] || data.source;

    let escNotice = '';
    if (data.escalated) {
      escNotice = `<div class="mt-2 text-xs text-orange-700 bg-orange-50 border border-orange-200 px-2 py-1.5 rounded">
        <i class="fas fa-user-tie mr-1"></i>해당 문의는 담당 상담원에게 이관되었습니다 (${escape(data.escalation_reason || '')})
      </div>`;
    }

    let sourcesHtml = '';
    if (data.retrieved_docs && data.retrieved_docs.length > 0) {
      sourcesHtml = '<div class="mt-2 space-y-1">' +
        '<div class="text-xs text-slate-500"><i class="fas fa-book mr-1"></i>참고 근거</div>' +
        data.retrieved_docs.map(d => `
          <div class="source-card">
            <div class="title"><i class="fas fa-file-lines mr-1 text-blue-500"></i>${escape(d.title)} <span class="text-slate-400 ml-1">(유사도 ${Math.round(d.similarity * 100)}%)</span></div>
            <div class="snippet">${escape(d.snippet)}</div>
          </div>`).join('') +
        '</div>';
    }

    const meta = `
      <div class="meta">
        <span class="badge bg-slate-100 text-slate-600 mr-1">${escape(sourceLabel)}</span>
        ${confidenceBadge(data.confidence ?? 0)}
        ${data.intent ? `<span class="ml-1 text-slate-400">의도: ${escape(data.intent)}</span>` : ''}
      </div>`;

    target.innerHTML = `
      <div class="avatar"><i class="fas fa-robot"></i></div>
      <div style="max-width:80%">
        <div class="bubble">${escape(data.answer_text || '답변을 생성하지 못했습니다.')}</div>
        ${meta}
        ${escNotice}
        ${sourcesHtml}
      </div>`;
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function renderError(target, msg) {
    target.innerHTML = `
      <div class="avatar"><i class="fas fa-triangle-exclamation"></i></div>
      <div>
        <div class="bubble" style="background:#fee2e2;color:#991b1b">
          ${escape(msg)}
        </div>
      </div>`;
  }

  function renderWelcome() {
    messagesEl.innerHTML = '';
    const div = document.createElement('div');
    div.className = 'msg-bot';
    div.innerHTML = `
      <div class="avatar"><i class="fas fa-robot"></i></div>
      <div>
        <div class="bubble">
          안녕하세요! AI 고객 응대 센터입니다. 무엇을 도와드릴까요?<br>
          <span class="text-xs text-slate-500">아래와 같은 문의를 시도해 보세요.</span>
        </div>
        <div class="mt-2 flex flex-wrap gap-1.5">
          ${['비밀번호를 잊어버렸어요', '환불은 어떻게 받나요?', 'API 토큰 발급 방법', '요금제 알려주세요']
            .map(s => `<button class="suggestion text-xs px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-100">${s}</button>`).join('')}
        </div>
      </div>`;
    messagesEl.appendChild(div);
    div.querySelectorAll('.suggestion').forEach(btn => {
      btn.addEventListener('click', () => {
        inputEl.value = btn.textContent;
        formEl.dispatchEvent(new Event('submit', { cancelable: true }));
      });
    });
  }

  async function sendQuestion(text) {
    appendUser(text);
    const placeholder = appendBotPlaceholder();
    try {
      const res = await fetch('/api/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question_text: text,
          channel: 'chat',
          session_id: sessionId
        })
      });
      const data = await res.json();
      if (!res.ok) {
        renderError(placeholder, data.error || '오류가 발생했습니다.');
        return;
      }
      renderBotResult(placeholder, data);
    } catch (err) {
      renderError(placeholder, '네트워크 오류: ' + (err.message || err));
    }
  }

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = inputEl.value.trim();
    if (!text) return;
    inputEl.value = '';
    sendQuestion(text);
  });

  resetBtn.addEventListener('click', () => {
    sessionId = 'sess_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    localStorage.setItem('chat_session_id', sessionId);
    renderWelcome();
  });

  renderWelcome();
})();
