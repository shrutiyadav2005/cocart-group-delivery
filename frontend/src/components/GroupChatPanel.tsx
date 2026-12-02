import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lock, MessageSquare, Send, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';
import { formatTimeOnly } from '../lib/format';
import { ChatMessage } from '../types';

interface GroupChatPanelProps {
  groupId: string;
  compact?: boolean;
}

export const GroupChatPanel: React.FC<GroupChatPanelProps> = ({ groupId, compact = false }) => {
  const { user } = useAuth();
  const { socket, connected, pushToast } = useSocket();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [chatActive, setChatActive] = useState(false);
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [closedReason, setClosedReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const loadMessages = useCallback(async () => {
    try {
      setError(null);
      const res = await api.get<{
        chat_active: boolean;
        can_send: boolean;
        is_read_only?: boolean;
        closed_reason: string | null;
        messages: ChatMessage[];
      }>(`/groups/${groupId}/messages`);
      setChatActive(res.data.chat_active);
      setIsReadOnly(Boolean(res.data.is_read_only) || !res.data.can_send);
      setClosedReason(res.data.closed_reason);
      setMessages(res.data.messages);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    if (!socket || !connected) return;

    socket.emit('group:join-room', groupId);

    const onMessage = (msg: ChatMessage) => {
      if (msg.group_id !== groupId) return;
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    };

    const onClosed = (payload: { group_id: string; reason?: string }) => {
      if (payload.group_id !== groupId) return;
      setIsReadOnly(true);
      setClosedReason(
        payload.reason ?? 'All group deliveries are completed. Group chat is now read-only.'
      );
    };

    const onGroupUpdated = (payload: { group_id: string }) => {
      if (payload.group_id === groupId) {
        void loadMessages();
      }
    };

    socket.on('chat:message', onMessage);
    socket.on('chat:closed', onClosed);
    socket.on('group:updated', onGroupUpdated);

    return () => {
      socket.off('chat:message', onMessage);
      socket.off('chat:closed', onClosed);
      socket.off('group:updated', onGroupUpdated);
    };
  }, [socket, connected, groupId, loadMessages]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || isReadOnly || !chatActive) return;

    setSending(true);
    try {
      const res = await api.post<{ message: ChatMessage }>(`/groups/${groupId}/messages`, {
        message: text,
      });
      setMessages((prev) =>
        prev.some((m) => m.id === res.data.message.id) ? prev : [...prev, res.data.message]
      );
      setDraft('');
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
      void loadMessages();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-instamart-100 shadow-card flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-instamart-800/10 flex items-center justify-between bg-gradient-to-r from-instamart-800 to-instamart-700 text-white">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-brand-500" />
          <div>
            <h3 className="text-sm font-bold text-white">Group Coordination Chat</h3>
            <p className="text-[11px] text-instamart-200">
              Coordinate gate pickup, delivery timing & instructions
            </p>
          </div>
        </div>
        <div
          className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
            connected ? 'bg-fresh-500/20 text-emerald-200 border border-emerald-400/30' : 'bg-amber-500/20 text-amber-100'
          }`}
        >
          {connected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
          {connected ? 'Live' : 'Connecting'}
        </div>
      </div>

      {/* Closed / Waiting Banner */}
      {closedReason && (
        <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center gap-2 text-xs text-slate-700 font-medium">
          <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span>{closedReason}</span>
        </div>
      )}

      {/* Messages Area */}
      <div
        className={`flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/40 ${
          compact ? 'h-64' : 'h-96'
        }`}
      >
        {loading ? (
          <p className="text-xs text-slate-500 text-center py-8">Loading messages...</p>
        ) : error ? (
          <p className="text-xs text-red-600 text-center py-8">{error}</p>
        ) : !chatActive ? (
          <p className="text-xs text-slate-500 text-center py-8">
            Chat unlocks automatically once the joining timer closes and payment begins.
          </p>
        ) : messages.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-8">
            No messages yet. Say hello to coordinate your delivery!
          </p>
        ) : (
          messages.map((m) => {
            const isMine = m.sender_id === user?.id;
            return (
              <div key={m.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                <span className="text-[10px] font-semibold text-slate-500 mb-0.5 px-1">
                  {isMine ? 'You' : m.sender_name} • {formatTimeOnly(m.created_at)}
                </span>
                <div
                  className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm shadow-xs ${
                    isMine
                      ? 'bg-brand-600 text-white rounded-br-sm'
                      : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                  }`}
                >
                  {m.message}
                </div>
              </div>
            );
          })
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Composer */}
      <form onSubmit={handleSend} className="p-3 border-t border-slate-200 bg-white flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={isReadOnly || !chatActive || sending}
          placeholder={
            isReadOnly
              ? 'Group chat is closed (read-only)'
              : !chatActive
                ? 'Waiting for payment stage...'
                : 'Message your group members...'
          }
          className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-100 disabled:text-slate-400"
        />
        <button
          type="submit"
          disabled={isReadOnly || !chatActive || sending || !draft.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-semibold transition"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
};
