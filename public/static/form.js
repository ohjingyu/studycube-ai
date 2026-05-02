// 입력 폼 채널

(function () {
  const formEl = document.getElementById('form-inquiry');
  const resultEl = document.getElementById('form-result');

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
      '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    }[c]));
  }

  formEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(formEl);
    const payload = {
      customer_name: fd.get('customer_name'),
      customer_email: fd.get('customer_email'),
      channel: fd.get('channel') || 'form',
      question_text: fd.get('question_text')
    };
    resultEl.classList.remove('hidden');
    resultEl.innerHTML = `<div class="p-4 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-700">
      <i class="fas fa-spinner fa-spin mr-2"></i>AI가 답변을 분석 중입니다...
    </div>`;

    try {
      const res = await fetch('/api/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        resultEl.innerHTML = `<div class="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          ${esc(data.error || '제출 실패')}</div>`;
        return;
      }

      const conf = Math.round((data.confidence ?? 0) * 100);
      const escNotice = data.escalated
        ? `<div class="mt-3 p-3 bg-orange-50 border border-orange-200 rounded text-sm text-orange-800">
            <i class="fas fa-user-tie mr-1"></i>이 문의는 담당 상담원에게 이관되었으며, 이메일로 추가 답변 드릴 예정입니다.</div>` : '';

      const sources = (data.retrieved_docs || []).map(d => `
        <li class="text-xs text-slate-600">
          <i class="fas fa-book mr-1 text-blue-500"></i>${esc(d.title)} (유사도 ${Math.round(d.similarity*100)}%)
        </li>`).join('');

      resultEl.innerHTML = `
        <div class="p-5 bg-green-50 border border-green-200 rounded-lg">
          <div class="flex items-center gap-2 mb-3">
            <i class="fas fa-check-circle text-green-600 text-lg"></i>
            <strong>문의가 접수되었습니다 (#${data.inquiry_id})</strong>
            <span class="ml-auto badge ${conf >= 70 ? 'conf-high' : conf >= 45 ? 'conf-mid' : 'conf-low'}">신뢰도 ${conf}%</span>
          </div>
          <div class="bg-white p-3 rounded text-sm text-slate-800 whitespace-pre-wrap">${esc(data.answer_text)}</div>
          ${sources ? `<ul class="mt-3 space-y-0.5">${sources}</ul>` : ''}
          ${escNotice}
        </div>`;
      formEl.reset();
    } catch (err) {
      resultEl.innerHTML = `<div class="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
        네트워크 오류: ${esc(err.message || err)}</div>`;
    }
  });
})();
