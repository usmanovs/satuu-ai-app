export type ConvState = 'ai_active' | 'human_requested' | 'human_handling';
export type MsgStatus = 'received' | 'pending' | 'accepted' | 'sent' | 'delivered' | 'read' | 'failed';
export type SenderRole = 'customer' | 'ai' | 'manager';
export type StateAction = 'takeover' | 'resume' | 'mark_read';
export type LeadLabel = 'cold' | 'warm' | 'hot';
export type Outcome = 'won' | 'lost';
export type PurchasedOption = 'recordings' | 'live' | 'mentorship';
export type LostReason = 'price' | 'no_time' | 'no_laptop' | 'trust' | 'other_topic' | 'later' | 'other';
export type Role = 'owner' | 'director' | 'manager';

export interface Me { user_id: string; role: Role; email: string | null; display_name: string | null }
export interface Member { user_id: string; email: string | null; display_name: string | null; role: Role; active: boolean }
export interface ManagerStats {
  user_id: string; name: string | null; assigned_total: number; assigned_period: number; logins: number; logins_today: number; logins_7d: number; opens_24h: number; opens_7d: number; last_login: string | null; open_now: number; replies: number; won: number; lost: number;
  avg_response_min: number | null;
}
export interface TeamStats {
  role: Role; since: string; managers: ManagerStats[];
  summary: { total: number; ai_active: number; human_requested: number; human_handling: number; unassigned: number; hot_open: number; won: number; lost: number };
}
/** Which product the AI on a number sells: the course, or the Satuu AI bot itself. */
export type Product = 'course' | 'salesbot';
export interface WaNumber {
  id: string; phone_number_id: string; display_phone: string | null; label: string;
  owner_user_id: string | null; assistant_name: string | null; assistant_profile: string | null; active: boolean;
  /** Missing on rows read before migration 32: treated as 'course'. */
  product?: Product;
  /** Which dashboard the chats belong to; missing = 'satuu'. 'jannat' chats are hidden from this inbox. */
  workspace?: string; // 'satuu' = this inbox; anything else ('jannat', 'yrys', 'kupuev', 'client') belongs to another dashboard
}
export type NumberPatch = Partial<{
  label: string; display_phone: string; owner_user_id: string | null; active: boolean; assistant_name: string; assistant_profile: string;
}>;
export type SimpleResult = { ok: true } | { ok: false; error: string };
/** A one-time link the owner passes to a teammate; the teammate sets their own password through it. */
export type LinkResult = { ok: true; link: string } | { ok: false; error: string };

export interface Conversation {
  id: string;
  business_id: string;
  contact_id: string;
  state: ConvState;
  state_version: number;
  state_updated_at: string;
  state_note: string | null;
  last_inbound_at: string | null;
  last_message_at: string | null;
  last_message_preview: string | null;
  manager_last_read_at: string | null;
  /** Set by the bot when a sales manager should step in; shown until a manager opens the chat. */
  manager_needed_at: string | null;
  manager_needed_reason: string | null;
  /** The sales manager responsible for this chat; null = unassigned (only owner/director see it). */
  assigned_to: string | null;
  assigned_at: string | null;
  /** The WhatsApp number this chat is on (one chat per customer per number). */
  wa_number_id: string;
  /** AI estimate of buying likelihood, 0-100. An estimate, not a probability. */
  lead_score: number | null;
  lead_label: LeadLabel | null;
  lead_reason: string | null;
  lead_scored_at: string | null;
  /** Set by a manager: the real result. */
  outcome: Outcome | null;
  outcome_at: string | null;
  /** Why the lead said no; set by the person who marked the chat as lost. */
  lost_reason?: LostReason | null;
  /** Which option the customer bought (set when the chat is marked as bought); drives the after-payment messages. */
  purchased_option?: PurchasedOption | null;
  /** When the AI first rated the lead hot (80+). */
  hot_alerted_at?: string | null;
  /** When a person last wrote in this chat. */
  last_manager_message_at?: string | null;
  contacts: { wa_id: string; display_name: string | null; /** the owner's own chat: never counted as a hot lead or in statistics */ is_internal?: boolean };
  /** How many customer messages arrived since the manager last opened the chat (filled by the backend). */
  unread_count?: number;
}

export interface FunnelStats {
  leads: number; dialog: number; interested: number; hot: number; qr: number; won: number; lost: number;
  hot_first_touch_min: number | null; hot_waiting_now: number;
}
export interface SalesReport { id: string; created_at: string; period_start: string; period_end: string; body: string }

export interface Message {
  id: string;
  conversation_id: string;
  provider_message_id: string | null;
  idempotency_key: string | null;
  sender_role: SenderRole;
  direction: 'inbound' | 'outbound';
  message_type: string;
  body: string;
  is_placeholder: boolean;
  template_name: string | null;
  message_timestamp: string;
  status: MsgStatus;
  status_updated_at: string;
  error_code: string | null;
  error_message: string | null;
  /** photo / video / document the customer sent (private storage path) */
  media_path?: string | null;
  media_mime?: string | null;
  media_name?: string | null;
  media_size?: number | null;
}

export interface IntegrationStatus {
  /** n8n human-reply webhook configured on the server (presence only, reachability is not probed) */
  send_configured: boolean;
  template_configured: boolean;
  /** Last time n8n asked "may the AI answer?" — null means n8n has never called. */
  last_ai_check_at: string | null;
  last_ingest_at: string | null;
}

export type OutcomeResult = { ok: true; outcome: Outcome | null } | { ok: false; error: string };

export type ActionResult = { ok: true; state: ConvState } | { ok: false; error: string };

export type SendResult =
  | { kind: 'accepted'; message: Message }
  /** Result unknown (n8n 5xx/timeout): message stays pending, nothing is retried automatically. */
  | { kind: 'unconfirmed'; message: Message }
  | { kind: 'failed'; message: Message; error: string }
  /** Refused before anything was created (wrong state, window closed, not connected, ...). */
  | { kind: 'rejected'; error: string; code: string }
  /** Could not reach our backend at all. The send may or may not have happened. */
  | { kind: 'network'; error: string };

export interface SendInput {
  conversationId: string;
  idempotencyKey: string;
  text?: string;
  useTemplate?: boolean;
}

export type ChangeEvent = { table: 'conversations' | 'messages' | 'contacts'; conversationId?: string };

export interface BotAlert {
  id: string;
  kind: 'error' | 'credits' | 'whatsapp_token' | 'unanswered' | 'tests_failed';
  title: string;
  detail: string | null;
  workflow: string | null;
  node: string | null;
  occurrences: number;
  created_at: string;
  last_seen_at: string;
}

export interface InboxBackend {
  /** Open problems with the bot (failed steps, no replies, failed automatic tests). */
  listBotAlerts(): Promise<BotAlert[]>;
  listConversations(): Promise<Conversation[]>;
  listMessages(conversationId: string): Promise<Message[]>;
  subscribe(onChange: (e: ChangeEvent) => void, onStatus: (s: 'on' | 'off') => void): () => void;
  action(conversationId: string, action: StateAction): Promise<ActionResult>;
  setOutcome(conversationId: string, outcome: Outcome | 'open'): Promise<OutcomeResult>;
  setLostReason(conversationId: string, reason: LostReason | null): Promise<SimpleResult>;
  setPurchasedOption(conversationId: string, option: PurchasedOption): Promise<SimpleResult>;
  funnelStats(days: number): Promise<FunnelStats>;
  listReports(): Promise<SalesReport[]>;
  /** Counts of lost chats by reason ('none' = no reason given). Only what the signed-in person may see. */
  lostReasons(): Promise<Record<string, number>>;
  me(): Promise<Me>;
  listNumbers(): Promise<WaNumber[]>;
  saveNumber(numberId: string, patch: NumberPatch): Promise<SimpleResult>;
  addNumber(input: { phone_number_id: string; display_phone: string; label: string; owner_user_id: string | null }): Promise<SimpleResult>;
  listTeam(): Promise<Member[]>;
  teamStats(days: number): Promise<TeamStats>;
  assign(conversationId: string, userId: string | null): Promise<SimpleResult>;
  addMember(input: { email: string; name: string; role: 'director' | 'manager' }): Promise<LinkResult>;
  memberLink(userId: string): Promise<LinkResult>;
  updateMember(userId: string, patch: { role?: 'director' | 'manager'; name?: string; active?: boolean }): Promise<SimpleResult>;
  removeMember(userId: string): Promise<SimpleResult>;
  sendReply(input: SendInput): Promise<SendResult>;
  integrationStatus(): Promise<IntegrationStatus>;
}
