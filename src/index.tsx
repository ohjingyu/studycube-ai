import { Hono } from 'hono'
import { renderer } from './renderer'
import api from './routes/api'
import type { Bindings } from './lib/types'

const app = new Hono<{ Bindings: Bindings }>()

// API 라우트
app.route('/api', api)

// SSR 화면
app.use(renderer)

// =====================================
// 고객 응대 화면 (FR-01, 사용자 인터페이스)
// =====================================
app.get('/', (c) => {
  return c.render(
    <div class="min-h-screen flex flex-col">
      <header class="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div class="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between">
          <div class="flex items-center gap-2">
            <i class="fas fa-robot text-blue-600 text-2xl"></i>
            <h1 class="text-lg font-bold">AI 고객 응대 센터</h1>
          </div>
          <nav class="flex items-center gap-3 text-sm">
            <a href="/" class="text-slate-700 hover:text-blue-600">
              <i class="fas fa-comments mr-1"></i>채팅 상담
            </a>
            <a href="/form" class="text-slate-700 hover:text-blue-600">
              <i class="fas fa-keyboard mr-1"></i>문의 폼
            </a>
            <a href="/admin" class="text-slate-700 hover:text-blue-600">
              <i class="fas fa-user-shield mr-1"></i>관리자
            </a>
          </nav>
        </div>
      </header>

      <main class="flex-1 max-w-5xl w-full mx-auto px-4 py-6">
        <div class="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex flex-col" style="height: calc(100vh - 180px);">
          <div class="px-5 py-3 border-b border-slate-100 bg-gradient-to-r from-blue-50 to-indigo-50">
            <div class="flex items-center justify-between">
              <div>
                <h2 class="font-semibold text-slate-800">
                  <i class="fas fa-headset text-blue-600 mr-2"></i>실시간 AI 상담
                </h2>
                <p class="text-xs text-slate-500 mt-0.5">
                  내부 기술/제품 문서를 근거로 답변드립니다 (RAG 기반)
                </p>
              </div>
              <span class="text-xs px-2 py-1 rounded-full bg-green-100 text-green-700">
                <i class="fas fa-circle text-[8px] mr-1"></i>온라인
              </span>
            </div>
          </div>

          <div id="chat-messages" class="flex-1 overflow-y-auto p-5 space-y-4">
            {/* 동적 채팅 메시지 영역 */}
          </div>

          <div class="border-t border-slate-100 p-3 bg-slate-50">
            <form id="chat-form" class="flex gap-2">
              <input
                id="chat-input"
                type="text"
                placeholder="문의 내용을 입력하세요 (예: 비밀번호 어떻게 바꾸나요?)"
                class="flex-1 px-4 py-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                autocomplete="off"
              />
              <button
                type="submit"
                class="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium flex items-center gap-2"
              >
                <i class="fas fa-paper-plane"></i>전송
              </button>
            </form>
            <div class="flex items-center justify-between mt-2 text-xs text-slate-500">
              <span>
                <i class="fas fa-info-circle mr-1"></i>
                Enter 키로 전송 · AI 신뢰도가 낮으면 상담원에게 자동 이관됩니다
              </span>
              <button id="reset-session" class="text-slate-500 hover:text-red-500">
                <i class="fas fa-redo mr-1"></i>새 대화
              </button>
            </div>
          </div>
        </div>
      </main>

      <script src="/static/chat.js"></script>
    </div>
  )
})

// =====================================
// 입력 폼 화면 (이메일/폼 채널)
// =====================================
app.get('/form', (c) => {
  return c.render(
    <div class="min-h-screen flex flex-col">
      <header class="bg-white border-b border-slate-200">
        <div class="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between">
          <a href="/" class="flex items-center gap-2 text-slate-700 hover:text-blue-600">
            <i class="fas fa-arrow-left"></i>
            <span class="text-sm">메인으로</span>
          </a>
          <h1 class="text-lg font-bold">
            <i class="fas fa-keyboard text-blue-600 mr-2"></i>문의 폼 작성
          </h1>
          <a href="/admin" class="text-sm text-slate-700 hover:text-blue-600">
            <i class="fas fa-user-shield mr-1"></i>관리자
          </a>
        </div>
      </header>

      <main class="flex-1 max-w-3xl w-full mx-auto px-4 py-8">
        <div class="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
          <h2 class="text-xl font-bold mb-1">문의 등록</h2>
          <p class="text-sm text-slate-500 mb-6">
            아래 양식을 작성해 주시면 AI가 빠르게 답변드리며, 필요 시 담당 상담원이 연락드립니다.
          </p>

          <form id="form-inquiry" class="space-y-4">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label class="block text-sm font-medium text-slate-700 mb-1">이름</label>
                <input
                  name="customer_name"
                  type="text"
                  required
                  class="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label class="block text-sm font-medium text-slate-700 mb-1">이메일</label>
                <input
                  name="customer_email"
                  type="email"
                  required
                  class="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">채널</label>
              <select
                name="channel"
                class="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="form">입력 폼</option>
                <option value="email">이메일</option>
              </select>
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">문의 내용</label>
              <textarea
                name="question_text"
                required
                rows={6}
                placeholder="문의 내용을 자세히 작성해 주세요"
                class="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              ></textarea>
            </div>
            <button
              type="submit"
              class="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium flex items-center justify-center gap-2"
            >
              <i class="fas fa-paper-plane"></i>문의 제출
            </button>
          </form>

          <div id="form-result" class="mt-6 hidden"></div>
        </div>
      </main>

      <script src="/static/form.js"></script>
    </div>
  )
})

// =====================================
// 관리자 화면 (FR-08, FR-10)
// =====================================
app.get('/admin', (c) => {
  return c.render(
    <div class="min-h-screen flex flex-col bg-slate-100">
      <header class="bg-slate-900 text-white">
        <div class="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <div class="flex items-center gap-3">
            <i class="fas fa-shield-halved text-blue-400 text-xl"></i>
            <h1 class="text-lg font-bold">관리자 콘솔</h1>
          </div>
          <div class="flex items-center gap-3 text-sm">
            <a href="/" class="text-slate-300 hover:text-white">
              <i class="fas fa-home mr-1"></i>고객 화면
            </a>
            <span id="user-info" class="text-slate-300"></span>
            <button id="logout-btn" class="hidden text-slate-300 hover:text-red-300">
              <i class="fas fa-sign-out-alt mr-1"></i>로그아웃
            </button>
          </div>
        </div>
      </header>

      {/* 로그인 화면 */}
      <div id="login-screen" class="flex-1 flex items-center justify-center px-4">
        <div class="bg-white rounded-xl shadow-md p-8 w-full max-w-md">
          <h2 class="text-xl font-bold mb-1 text-center">관리자/상담원 로그인</h2>
          <p class="text-sm text-slate-500 text-center mb-6">
            테스트 계정: admin/admin1234, agent1/agent1234
          </p>
          <form id="login-form" class="space-y-4">
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">아이디</label>
              <input
                name="username"
                type="text"
                required
                class="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-700 mb-1">비밀번호</label>
              <input
                name="password"
                type="password"
                required
                class="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div id="login-error" class="hidden text-sm text-red-600"></div>
            <button
              type="submit"
              class="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium"
            >
              <i class="fas fa-sign-in-alt mr-2"></i>로그인
            </button>
          </form>
        </div>
      </div>

      {/* 관리자 대시보드 */}
      <div id="admin-screen" class="hidden flex-1">
        <nav class="bg-white border-b border-slate-200">
          <div class="max-w-7xl mx-auto px-4 flex gap-1 overflow-x-auto">
            <button data-tab="dashboard" class="tab-btn active-tab">
              <i class="fas fa-chart-line mr-1"></i>대시보드
            </button>
            <button data-tab="inquiries" class="tab-btn">
              <i class="fas fa-inbox mr-1"></i>문의 목록
            </button>
            <button data-tab="escalations" class="tab-btn">
              <i class="fas fa-user-tie mr-1"></i>에스컬레이션
            </button>
            <button data-tab="documents" class="tab-btn">
              <i class="fas fa-file-alt mr-1"></i>지식베이스
            </button>
            <button data-tab="logs" class="tab-btn">
              <i class="fas fa-clipboard-list mr-1"></i>운영 로그
            </button>
          </div>
        </nav>

        <main class="max-w-7xl mx-auto px-4 py-6">
          <div id="tab-content"></div>
        </main>
      </div>

      <script src="/static/admin.js"></script>
    </div>
  )
})

export default app
