// 자료사전(Data Dictionary) 기반 공통 타입

export type Bindings = {
  DB: D1Database;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
};

export type Role = 'customer' | 'agent' | 'admin';

export interface User {
  id: number;
  username: string;
  display_name: string;
  role: Role;
  email?: string;
}

export interface Inquiry {
  id: number;
  customer_id?: number | null;
  customer_name?: string | null;
  customer_email?: string | null;
  channel: 'chat' | 'email' | 'form' | 'web';
  question_text: string;
  status: 'received' | 'analyzing' | 'answered' | 'escalated' | 'failed';
  session_id?: string | null;
  created_at: string;
}

export interface AnalyzedQuery {
  id: number;
  inquiry_id: number;
  intent: string;
  keywords: string;
  normalized_query: string;
  confidence: number;
}

export interface RetrievedDocument {
  id: number;
  title: string;
  category: string;
  content: string;
  similarity: number;
  snippet: string;
}

export interface GeneratedResponse {
  id: number;
  inquiry_id: number;
  answer_text: string;
  source: 'gemini' | 'faq_template' | 'agent';
  confidence: number;
  model_name?: string;
  sources?: RetrievedDocument[];
}

export interface EscalationTicket {
  id: number;
  inquiry_id: number;
  reason: string;
  status: 'pending' | 'in_progress' | 'resolved';
  assigned_agent_id?: number | null;
  resolution_note?: string | null;
}
