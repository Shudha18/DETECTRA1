import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  SparklesIcon,
  PaperAirplaneIcon,
  PlusIcon,
  TrashIcon,
  FolderOpenIcon,
  DocumentTextIcon,
  ShieldCheckIcon,
  BellAlertIcon,
  ArrowRightIcon,
} from '@heroicons/react/24/outline';
import {
  ragQuery,
  getConversations,
  createConversation,
  getConversation,
  deleteConversation,
} from '../../services/aiSearch.service';
import { sourceMeta } from './SearchResults';
import { describeApiError } from '../../utils/requestErrors';

const SOURCE_ICONS = {
  CASE: FolderOpenIcon,
  DOCUMENT: DocumentTextIcon,
  EVIDENCE: ShieldCheckIcon,
  EMERGENCY: BellAlertIcon,
};

const SUGGESTIONS = [
  'Summarize the key facts across my authorized cases.',
  'What do we know about the suspects in the fraud ring case?',
  'List evidence mentions of a bank account.',
  'Are there any documents mentioning the phrase phishing?',
];

const inputClass =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder-slate-400 dark:placeholder-slate-500';

function SourcesPanel({ sources, label }) {
  return (
    <div className="flex flex-col gap-2">
      {label && <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>}
      {sources.length === 0 ? (
        <p className="text-xs text-slate-500">Sources appear here when the assistant cites authorized records.</p>
      ) : (
        sources.map((src, i) => {
          const Icon = SOURCE_ICONS[src.sourceType] || DocumentTextIcon;
          return (
            <div key={i} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 p-2.5">
              <div className="flex items-center gap-2">
                <Icon className="h-4 w-4 flex-shrink-0 text-sky-400" />
                <span className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">{src.title || src.sourceId}</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-[11px] uppercase text-slate-500">{sourceMeta(src).label}</span>
                <span className="text-[11px] text-slate-500">Relevance {(Number(src.score) || 0).toFixed(2)}</span>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

function MessageBubble({ msg, onFocusSources, focused }) {
  const isUser = msg.role === 'user';
  const nSources = Array.isArray(msg.sources) ? msg.sources.length : 0;
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
          isUser
            ? 'bg-indigo-600 text-white'
            : 'border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 text-slate-800 dark:text-slate-200'
        }`}
      >
        {msg.content}
        {!isUser && nSources > 0 && (
          <button
            type="button"
            onClick={() => onFocusSources(msg)}
            className={`mt-2 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
              focused
                ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 hover:text-sky-300'
            }`}
          >
            Sources ({nSources})
          </button>
        )}
      </div>
    </div>
  );
}

export default function AIAssistant({ caseId = null, caseTitle = '', caseNumber = '' }) {
  const [question, setQuestion] = useState('');
  const [conversations, setConversations] = useState([]);
  const [activeConversation, setActiveConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [focusSources, setFocusSources] = useState({ sources: [], label: '' });
  const bottomRef = useRef(null);

  const loadConversations = useCallback(async () => {
    try {
      const res = await getConversations(caseId);
      const data = res.data || res;
      setConversations(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to load conversations:', err);
    }
  }, [caseId]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (bottomRef.current) bottomRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  const startNewConversation = async () => {
    setError(null);
    try {
      const title = caseId && caseTitle ? `Case: ${caseTitle}` : 'Global Intelligence';
      const res = await createConversation(caseId, title);
      const conv = res.data || res;
      setActiveConversation(conv);
      setMessages([]);
      setFocusSources({ sources: [], label: '' });
      setConversations((prev) => [conv, ...prev]);
    } catch (err) {
      setError(describeApiError(err, 'Failed to start a conversation'));
    }
  };

  const selectConversation = async (conv) => {
    setActiveConversation(conv);
    setError(null);
    try {
      const res = await getConversation(conv.conversationId);
      const data = res.data || res;
      const msgs = Array.isArray(data.messages) ? data.messages : [];
      setMessages(msgs);
      const lastAssistant = [...msgs].reverse().find((m) => m.role === 'assistant');
      setFocusSources({
        sources: (lastAssistant && lastAssistant.sources) || [],
        label: lastAssistant ? 'Sources from conversation' : '',
      });
    } catch (err) {
      setMessages([]);
      setFocusSources({ sources: [], label: '' });
    }
  };

  const handleDelete = async (conv) => {
    try {
      await deleteConversation(conv.conversationId);
      setConversations((prev) => prev.filter((c) => c.conversationId !== conv.conversationId));
      if (activeConversation?.conversationId === conv.conversationId) {
        setActiveConversation(null);
        setMessages([]);
        setFocusSources({ sources: [], label: '' });
      }
    } catch (err) {
      setError(describeApiError(err, 'Failed to delete conversation'));
    }
  };

  const handleAsk = useCallback(
    async (e) => {
      e.preventDefault();
      if (!question.trim() || loading) return;

      const userMsg = { role: 'user', content: question.trim(), createdAt: new Date().toISOString() };
      setMessages((prev) => [...prev, userMsg]);
      setQuestion('');
      setError(null);
      setLoading(true);

      try {
        const res = await ragQuery(userMsg.content, { caseId, conversationId: activeConversation?.conversationId });
        const data = res.data || res;
        const assistantMsg = {
          role: 'assistant',
          content: data.answer || 'No response generated.',
          sources: data.sources || [],
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, assistantMsg]);
        setFocusSources({ sources: assistantMsg.sources, label: 'Latest response' });
      } catch (err) {
        setError(describeApiError(err, 'Failed to get a response from the assistant'));
      } finally {
        setLoading(false);
      }
    },
    [question, loading, caseId, activeConversation]
  );

  const runSuggestion = (text) => {
    setQuestion(text);
  };

  return (
    <div className="flex flex-col min-h-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <SparklesIcon className="h-5 w-5 text-indigo-300" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">DETECTRA Intelligence Assistant</h3>
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Ask questions across your authorized case data. Responses are AI-assisted and advisory.
          </p>
        </div>
        <button
          type="button"
          onClick={startNewConversation}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg shadow-sm shadow-indigo-500/30 transition-colors"
        >
          <PlusIcon className="h-4 w-4" /> New Chat
        </button>
      </div>

      {caseId && (
        <Link
          to={`/cases/${caseId}`}
          className="mb-3 inline-flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20 transition-colors"
        >
          <FolderOpenIcon className="h-4 w-4" />
          {caseNumber ? `CASE ${caseNumber}` : 'Case'} — {caseTitle || 'Case scoped assistant'}
          <ArrowRightIcon className="h-3.5 w-3.5" />
        </Link>
      )}

      {error && (
        <div className="mb-3 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-2.5 text-sm text-red-300" role="alert">
          {error}
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[15rem_1fr_16rem]">
        <div className="flex min-h-0 flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40">
          <p className="px-3 pt-3 pb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Conversations</p>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {conversations.length === 0 ? (
              <p className="px-1 py-6 text-center text-xs text-slate-500">
                No open conversations yet. Start a new chat to begin.
              </p>
            ) : (
              conversations.map((conv) => (
                <div
                  key={conv.conversationId}
                  className={`group mb-1 flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm transition-colors ${
                    activeConversation?.conversationId === conv.conversationId
                      ? 'bg-indigo-600/20 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectConversation(conv)}
                    className="min-w-0 flex-1 truncate text-left"
                    title={conv.title || 'Conversation'}
                  >
                    {conv.title || 'Conversation'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(conv)}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-500 hover:text-red-400 transition-opacity"
                    aria-label="Delete conversation"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="flex min-h-0 flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40">
          <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-3">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                <SparklesIcon className="h-9 w-9 text-slate-600" />
                <p className="mt-3 text-sm text-slate-700 dark:text-slate-300">Ask the Intelligence Assistant a question to begin.</p>
                <div className="mt-4 flex max-w-md flex-col gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => runSuggestion(s)}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-300 hover:border-indigo-500/40 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((msg, idx) => (
                  <MessageBubble
                    key={idx}
                    msg={msg}
                    focused={focusSources.sources === (msg.sources || [])}
                    onFocusSources={(m) => setFocusSources({ sources: m.sources || [], label: 'Selected response' })}
                  />
                ))}
                {loading && (
                  <div className="flex justify-start">
                    <div className="flex items-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 px-4 py-2.5 text-sm text-slate-600 dark:text-slate-400">
                      <div className="h-4 w-4 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                      Analyzing authorized records...
                    </div>
                  </div>
                )}
                <div ref={bottomRef} />
              </>
            )}
          </div>

          <form onSubmit={handleAsk} className="flex gap-2 p-3 border-t border-slate-200 dark:border-slate-800">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask the Intelligence Assistant..."
              className={inputClass}
              maxLength={500}
              disabled={loading}
            />
            <button
              type="submit"
              disabled={loading || !question.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed shadow-sm shadow-indigo-500/30 transition-colors"
            >
              <PaperAirplaneIcon className="h-4 w-4" /> Ask
            </button>
          </form>
        </div>

        <div className="flex min-h-0 flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40">
          <p className="px-3 pt-3 pb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Sources &amp; Citations</p>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
            <SourcesPanel sources={focusSources.sources} label={focusSources.label} />
          </div>
        </div>
      </div>

      <p className="mt-2 text-xs text-slate-500">
        AI-assisted advisory. All queries and responses are logged and audited. Verify any output against official
        records before acting.
      </p>
    </div>
  );
}