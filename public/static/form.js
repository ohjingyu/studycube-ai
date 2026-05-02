// 입력 폼 채널

(function () {
  const formEl = document.getElementById('form-inquiry');
  const resultEl = document.getElementById('form-result');
  const submitBtn = document.getElementById('submit-btn');
  const textarea = formEl.querySelector('textarea[name="question_text"]');
  const charCount = document.getElementById('char-count');

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
      '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    }[c]));
  }

  // 글자 수 카운터
  function updateCount() {
    const len = (textarea.value || '').length;
    charCount.textContent = `${len} / 2000`;
    charCount.classList.toggle('text-red-500', len > 1900);
  }
  textarea.addEventListener('input', updateCount);
  updateCount();

  formEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(formEl);
    const text = (fd.get('question_text') || '').toString().trim();
    if (text.length < 2) {
      alert('문의 내용을 2자 이상 입력해 주세요.');
      return;
    }

    const payload = {
      customer_name: fd.get('customer_name'),
      customer_email: fd.get('customer_email'),
      channel: fd.get('channel') || 'form',
      question_text: text
    };

    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 처리 중...';

    resultEl.classList.remove('hidden');
    resultEl.innerHTML = `
      <div class="p-4 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-700">
        <div class="flex items-center gap-2 mb-2">
          <i class="fas fa-spinner fa-spin"></i>
          <strong>AI가 답변을 생성하고 있습니다</strong>
        </div>
        <ol class="list-decimal list-inside text-xs space-y-0.5 ml-1">
          <li>질의 의도 분석 중...</li>
          <li>스터디큐브 가이드 문서에서 근거 검색 중...</li>
          <li>답변 생성 및 신뢰도 평가 중...</li>
        </ol>
      </div>`;
    resultEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    try {
      const res = await fetch('/api/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        resultEl.innerHTML = `<div class="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          <i class="fas fa-circle-exclamation mr-1"></i>${esc(data.error || '제출 실패')}</div>`;
        return;
      }

      const conf = Math.round((data.confidence ?? 0) * 100);
      const confCls = conf >= 70 ? 'conf-high' : conf >= 45 ? 'conf-mid' : 'conf-low';
      const confLabel = conf >= 70 ? '높음' : conf >= 45 ? '보통' : '낮음';

      const escNotice = data.escalated
        ? `<div class="mt-3 p-3 bg-orange-50 border border-orange-200 rounded text-sm text-orange-800">
            <div class="font-semibold mb-1"><i class="fas fa-user-tie mr-1"></i>담당 상담원에게 이관되었습니다</div>
            <div class="text-xs">AI 답변의 신뢰도가 기준치(45%) 미만이어서 정확한 안내를 위해 상담원에게 전달했습니다.
            영업일 기준 1일 내 입력하신 이메일(<strong>${esc(payload.customer_email || '')}</strong>)로 회신드립니다.</div>
          </div>`
        : `<div class="mt-3 p-3 bg-green-50 border border-green-200 rounded text-xs text-green-800">
            <i class="fas fa-circle-check mr-1"></i>AI 자동 답변이 완료되었습니다. 추가 문의가 있으시면 다시 등록해 주세요.
          </div>`;

      const sources = (data.retrieved_docs || []).map(d => `
        <li class="text-xs text-slate-600">
          <i class="fas fa-book mr-1 text-blue-500"></i>${esc(d.title)}
          <span class="text-slate-400">(유사도 ${Math.round((d.similarity || 0)*100)}%)</span>
        </li>`).join('');

      resultEl.innerHTML = `
        <div class="p-5 bg-green-50 border border-green-200 rounded-lg">
          <div class="flex items-center gap-2 mb-3 flex-wrap">
            <i class="fas fa-check-circle text-green-600 text-lg"></i>
            <strong>문의가 접수되었습니다</strong>
            <span class="text-xs text-slate-500">접수번호 #${data.inquiry_id}</span>
            <span class="ml-auto badge ${confCls}" title="AI 답변 신뢰도">
              신뢰도 ${conf}% · ${confLabel}
            </span>
          </div>
          <div class="bg-white p-3 rounded text-sm text-slate-800 whitespace-pre-wrap border border-slate-200">${esc(data.answer_text)}</div>
          ${sources ? `
            <div class="mt-3">
              <div class="text-xs text-slate-500 mb-1"><i class="fas fa-book-open mr-1"></i>답변 근거 문서</div>
              <ul class="space-y-0.5">${sources}</ul>
            </div>` : ''}
          ${escNotice}
          <div class="mt-3 pt-3 border-t border-green-200 flex items-center justify-between text-xs text-slate-500">
            <span><i class="fas fa-envelope mr-1"></i>${esc(payload.customer_email || '')}</span>
            <button id="new-inquiry" class="text-blue-600 hover:underline">
              <i class="fas fa-plus-circle mr-1"></i>새 문의 작성
            </button>
          </div>
        </div>`;
      formEl.reset();
      updateCount();

      const newBtn = document.getElementById('new-inquiry');
      if (newBtn) {
        newBtn.addEventListener('click', () => {
          resultEl.classList.add('hidden');
          resultEl.innerHTML = '';
          formEl.querySelector('input[name="customer_name"]').focus();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
      }
    } catch (err) {
      resultEl.innerHTML = `<div class="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
        <i class="fas fa-circle-exclamation mr-1"></i>네트워크 오류: ${esc(err.message || err)}</div>`;
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="fas fa-paper-plane"></i>문의 제출하기';
    }
  });
})();
