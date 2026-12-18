import React, { useState, useEffect, useRef, useMemo } from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  Sparkles, MessageSquare, FileText, Clock, BookOpen,
  Lightbulb, Copy, Check, Send, X, RefreshCw,
  Bot, User, ChevronRight, AlertCircle, HelpCircle,
  ExternalLink, Trash2
} from 'lucide-react';
import { Flipbook } from '../../types';
import { authFetch } from '../../services/rbacApi';
import { DRAWER_SPRING } from '../../lib/motion';

export interface AiDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  flipbook: Flipbook;
  currentPage?: number;
  onNavigateToPage?: (pageNumber: number) => void;
}

export interface SummaryData {
  summary: string;
  keyTakeaways: string[];
  readingTimeMinutes: number;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  relevantPages?: number[];
  timestamp: string;
}

export const AiDrawer: React.FC<AiDrawerProps> = ({
  isOpen,
  onClose,
  flipbook,
  currentPage,
  onNavigateToPage
}) => {
  const [activeTab, setActiveTab] = useState<'summary' | 'qa'>('summary');

  const [summaryData, setSummaryData] = useState<SummaryData | null>(null);
  const [isSummaryLoading, setIsSummaryLoading] = useState<boolean>(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState<boolean>(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputQuery, setInputQuery] = useState<string>('');
  const [isChatLoading, setIsChatLoading] = useState<boolean>(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const totalWordCount = useMemo(() => {
    const fullText = flipbook.pages.map(p => p.text || '').join(' ');
    return fullText.trim() ? fullText.trim().split(/\s+/).length : 0;
  }, [flipbook]);

  const suggestedPrompts = useMemo(() => [
    'What is this publication about?',
    'What are the key takeaways?',
    'What practical solutions are proposed?',
    'Who is the target audience for this book?'
  ], []);

  const generateSummary = async () => {
    setIsSummaryLoading(true);
    setSummaryError(null);
    try {
      const res = await authFetch(`/api/flipbooks/${encodeURIComponent(flipbook.id)}/ai-summary`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate AI summary.');
      }
      setSummaryData(data);
    } catch (err: unknown) {
      setSummaryError(err instanceof Error ? err.message : 'Unable to generate AI summary right now.');
    } finally {
      setIsSummaryLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && !summaryData && !isSummaryLoading) {
      generateSummary();
    }
  }, [isOpen]);

  useEffect(() => {
    if (activeTab === 'qa') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, activeTab]);

  useEffect(() => {
    if (isOpen && activeTab === 'qa') {
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [isOpen, activeTab]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleCopySummary = () => {
    if (!summaryData) return;
    const textToCopy = `Summary of "${flipbook.title}":\n\n${summaryData.summary}\n\nKey Takeaways:\n${summaryData.keyTakeaways.map((t, i) => `${i + 1}. ${t}`).join('\n')}`;
    navigator.clipboard.writeText(textToCopy);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  const handleSendMessage = async (queryText?: string) => {
    const textToSend = (queryText || inputQuery).trim();
    if (!textToSend || isChatLoading) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: textToSend,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages(prev => [...prev, userMsg]);
    setInputQuery('');
    setIsChatLoading(true);
    setChatError(null);

    try {
      const res = await authFetch(`/api/flipbooks/${encodeURIComponent(flipbook.id)}/ai-chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: textToSend })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'AI Assistant request failed.');
      }

      const botMsg: ChatMessage = {
        id: `bot-${Date.now()}`,
        sender: 'assistant',
        text: data.answer || 'No response generated.',
        relevantPages: data.relevantPages || [],
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };

      setMessages(prev => [...prev, botMsg]);
    } catch (err: unknown) {
      setChatError(err instanceof Error ? err.message : 'Unable to reach AI Assistant.');
    } finally {
      setIsChatLoading(false);
    }
  };

  const handleClearChat = () => {
    setMessages([]);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <m.div
            key="ai-drawer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 bg-[#0A1128]/20 backdrop-blur-sm z-50 no-print"
            onClick={onClose}
            aria-hidden="true"
          />

          <m.aside
            key="ai-drawer-panel"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={DRAWER_SPRING}
            className="fixed top-0 right-0 bottom-0 w-full sm:w-[440px] max-w-full z-50 bg-[#FFFFFF] border-l border-[#DCE3EC] shadow-card flex flex-col text-[#0A1128] no-print"
            role="dialog"
            aria-label="AI Publication Assistant"
          >

        <div className="flex items-center justify-between p-4 border-b border-[#DCE3EC] bg-[#EDF1F5]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#0145F2] flex items-center justify-center shadow-card">
              <Sparkles className="w-5 h-5 text-[#FFFFFF]" />
            </div>
            <div>
              <h2 className="font-bold text-sm tracking-tight text-[#0A1128] flex items-center gap-2">
                Flipverse AI
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-lg bg-[#E0E8FF] text-[#0145F2] flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-lg bg-[#0145F2] animate-pulse" />
                  Workers AI
                </span>
              </h2>
              <p className="text-xs text-[#5A657D] truncate max-w-[220px]">
                {flipbook.title}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="text-[#5A657D] hover:text-[#0A1128] bg-[#FFFFFF] hover:bg-[#E0E8FF] border border-[#DCE3EC] p-2 rounded-lg transition"
            aria-label="Close AI Drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 pt-3 pb-2 bg-[#EDF1F5]">
          <div className="grid grid-cols-2 p-1 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('summary')}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition ${
                activeTab === 'summary'
                  ? 'bg-[#0145F2] text-[#FFFFFF] shadow-card'
                  : 'text-[#5A657D] hover:text-[#0A1128]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Summary & Takeaways
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('qa')}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition ${
                activeTab === 'qa'
                  ? 'bg-[#0145F2] text-[#FFFFFF] shadow-card'
                  : 'text-[#5A657D] hover:text-[#0A1128]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Ask this Book
              {messages.length > 0 && (
                <span className="w-4 h-4 rounded-lg bg-[#FFFFFF]/20 text-[10px] font-bold flex items-center justify-center">
                  {messages.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {activeTab === 'summary' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-[#EDF1F5] border border-[#DCE3EC] rounded-lg p-2.5 text-center">
                <div className="flex items-center justify-center gap-1 text-[#0145F2] text-xs mb-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Read Time</span>
                </div>
                <div className="text-sm font-bold text-[#0A1128]">
                  {summaryData?.readingTimeMinutes ?? 1} min
                </div>
              </div>

              <div className="bg-[#EDF1F5] border border-[#DCE3EC] rounded-lg p-2.5 text-center">
                <div className="flex items-center justify-center gap-1 text-[#0145F2] text-xs mb-1">
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Total Pages</span>
                </div>
                <div className="text-sm font-bold text-[#0A1128]">
                  {flipbook.pages.length}
                </div>
              </div>

              <div className="bg-[#EDF1F5] border border-[#DCE3EC] rounded-lg p-2.5 text-center">
                <div className="flex items-center justify-center gap-1 text-[#0145F2] text-xs mb-1">
                  <FileText className="w-3.5 h-3.5" />
                  <span>Words</span>
                </div>
                <div className="text-sm font-bold text-[#0A1128]">
                  ~{totalWordCount}
                </div>
              </div>
            </div>

            {isSummaryLoading ? (
              <div className="space-y-4 py-6">
                <div className="space-y-2 animate-pulse">
                  <div className="h-4 bg-[#DCE3EC] rounded-lg w-1/3" />
                  <div className="h-20 bg-[#EDF1F5] rounded-lg border border-[#DCE3EC]" />
                </div>
                <div className="space-y-2 animate-pulse pt-2">
                  <div className="h-4 bg-[#DCE3EC] rounded-lg w-1/2" />
                  <div className="h-12 bg-[#EDF1F5] rounded-lg border border-[#DCE3EC]" />
                  <div className="h-12 bg-[#EDF1F5] rounded-lg border border-[#DCE3EC]" />
                  <div className="h-12 bg-[#EDF1F5] rounded-lg border border-[#DCE3EC]" />
                </div>
              </div>
            ) : summaryData ? (
              <>
                <div className="bg-[#EDF1F5] border border-[#DCE3EC] rounded-lg p-4 space-y-3 relative overflow-hidden group">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#0145F2] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      Executive Summary
                    </span>
                    <button
                      type="button"
                      onClick={handleCopySummary}
                      className="text-xs text-[#5A657D] hover:text-[#0145F2] flex items-center gap-1 bg-[#FFFFFF] hover:bg-[#E0E8FF] border border-[#DCE3EC] px-2 py-1 rounded-lg transition"
                      title="Copy summary to clipboard"
                    >
                      {isCopied ? <Check className="w-3.5 h-3.5 text-[#0145F2]" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{isCopied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  <p className="text-sm text-[#0A1128] leading-relaxed">
                    {summaryData.summary}
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#0145F2] flex items-center gap-1.5">
                      <Lightbulb className="w-3.5 h-3.5" />
                      Key Highlights & Takeaways
                    </span>
                    <span className="text-xs text-[#5A657D]">
                      {summaryData.keyTakeaways.length} points
                    </span>
                  </div>

                  <div className="space-y-2">
                    {summaryData.keyTakeaways.map((takeaway, idx) => (
                      <div
                        key={idx}
                        className="bg-[#EDF1F5] border border-[#DCE3EC] rounded-lg p-3 flex items-start gap-3 hover:bg-[#E0E8FF]/40 transition group"
                      >
                        <span className="w-6 h-6 rounded-lg bg-[#E0E8FF] text-[#0145F2] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <p className="text-xs text-[#0A1128] leading-relaxed">
                          {takeaway}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={generateSummary}
                    className="text-xs text-[#0A1128] hover:text-[#0145F2] flex items-center gap-1.5 bg-[#EDF1F5] hover:bg-[#E0E8FF] border border-[#DCE3EC] px-3 py-1.5 rounded-lg transition"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Regenerate Summary
                  </button>
                </div>
              </>
            ) : summaryError ? (
              <div className="text-center py-10 space-y-3">
                <AlertCircle className="w-8 h-8 text-[#BE123C] mx-auto" />
                <p className="text-xs font-medium text-[#BE123C]">{summaryError}</p>
                <button
                  type="button"
                  onClick={generateSummary}
                  className="px-4 py-2 bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] rounded-lg text-xs font-semibold shadow-card transition"
                >
                  Retry Summary
                </button>
              </div>
            ) : (
              <div className="text-center py-10 space-y-3">
                <AlertCircle className="w-8 h-8 text-[#5A657D] mx-auto" />
                <p className="text-xs text-[#5A657D]">No summary generated yet.</p>
                <button
                  type="button"
                  onClick={generateSummary}
                  className="px-4 py-2 bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] rounded-lg text-xs font-semibold shadow-card transition"
                >
                  Generate Summary
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'qa' && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {messages.length === 0 ? (
                <div className="space-y-4 py-4">
                  <div className="bg-[#EDF1F5] border border-[#DCE3EC] rounded-lg p-4 text-center space-y-2">
                    <div className="w-10 h-10 rounded-lg bg-[#0145F2] flex items-center justify-center mx-auto shadow-card">
                      <Bot className="w-5 h-5 text-[#FFFFFF]" />
                    </div>
                    <h3 className="text-sm font-semibold text-[#0A1128]">Ask this Publication</h3>
                    <p className="text-xs text-[#5A657D] leading-relaxed">
                      I have analyzed all {flipbook.pages.length} pages of "{flipbook.title}". Ask questions to find facts, explanations, or specific details with direct page citations.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A657D] flex items-center gap-1">
                      <HelpCircle className="w-3.5 h-3.5 text-[#0145F2]" />
                      Suggested questions:
                    </span>
                    <div className="space-y-1.5">
                      {suggestedPrompts.map((prompt, idx) => (
                        <button
                          type="button"
                          key={idx}
                          onClick={() => handleSendMessage(prompt)}
                          className="w-full text-left p-2.5 rounded-lg bg-[#EDF1F5] hover:bg-[#E0E8FF] border border-[#DCE3EC] hover:border-[#0145F2]/40 text-xs text-[#0A1128] transition flex items-center justify-between group"
                        >
                          <span className="truncate">{prompt}</span>
                          <ChevronRight className="w-3.5 h-3.5 text-[#5A657D] group-hover:text-[#0145F2] group-hover:translate-x-0.5 transition-all shrink-0 ml-2" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                messages.map(msg => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'} space-y-1`}
                  >
                    <div className="flex items-center gap-1.5 px-1">
                      {msg.sender === 'assistant' ? (
                        <div className="flex items-center gap-1 text-[11px] text-[#0145F2] font-semibold">
                          <Bot className="w-3 h-3" />
                          <span>Flipverse AI</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 text-[11px] text-[#5A657D] font-semibold">
                          <User className="w-3 h-3" />
                          <span>You</span>
                        </div>
                      )}
                      <span className="text-[10px] text-[#5A657D]">{msg.timestamp}</span>
                    </div>

                    <div
                      className={`max-w-[88%] rounded-lg px-4 py-3 text-xs leading-relaxed ${
                        msg.sender === 'user'
                          ? 'bg-[#0145F2] text-[#FFFFFF] rounded-lg shadow-card'
                          : 'bg-[#EDF1F5] border border-[#DCE3EC] text-[#0A1128] rounded-lg space-y-2'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{msg.text}</p>

                      {msg.relevantPages && msg.relevantPages.length > 0 && (
                        <div className="pt-2 mt-2 border-t border-[#DCE3EC] flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] text-[#5A657D] font-medium mr-1">Cited Pages:</span>
                          {msg.relevantPages.map(pageNum => (
                            <button
                              type="button"
                              key={pageNum}
                              onClick={() => onNavigateToPage?.(pageNum)}
                              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-[#E0E8FF] text-[#0145F2] hover:bg-[#0145F2] hover:text-[#FFFFFF] transition flex items-center gap-1"
                              title={`Jump to Page ${pageNum}`}
                            >
                              Page {pageNum}
                              <ExternalLink className="w-2.5 h-2.5 opacity-70" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}

              {isChatLoading && (
                <div className="flex items-center gap-2 text-xs text-[#5A657D] bg-[#EDF1F5] border border-[#DCE3EC] w-fit px-3 py-2 rounded-lg animate-pulse">
                  <Bot className="w-3.5 h-3.5 text-[#0145F2] animate-spin" />
                  <span>Analyzing publication pages...</span>
                </div>
              )}

              {chatError && (
                <div className="p-3 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] text-xs text-[#BE123C] font-medium">
                  {chatError}
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            <div className="p-3 border-t border-[#DCE3EC] bg-[#EDF1F5] space-y-2">
              {messages.length > 0 && (
                <div className="flex justify-between items-center px-1">
                  <span className="text-[10px] text-[#5A657D]">
                    Press Enter to send
                  </span>
                  <button
                    type="button"
                    onClick={handleClearChat}
                    className="text-[10px] text-[#5A657D] hover:text-[#BE123C] flex items-center gap-1 transition"
                  >
                    <Trash2 className="w-3 h-3" />
                    Clear chat
                  </button>
                </div>
              )}

              <form
                onSubmit={e => {
                  e.preventDefault();
                  handleSendMessage();
                }}
                className="flex items-center gap-2"
              >
                <input
                  ref={inputRef}
                  type="text"
                  value={inputQuery}
                  onChange={e => setInputQuery(e.target.value)}
                  placeholder="Ask a question about this book..."
                  disabled={isChatLoading}
                  className="flex-1 bg-[#FFFFFF] border border-[#DCE3EC] focus:border-[#0145F2] rounded-lg px-3.5 py-2.5 text-xs text-[#0A1128] placeholder-[#5A657D] focus:outline-none focus:ring-4 focus:ring-[#E0E8FF] transition disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!inputQuery.trim() || isChatLoading}
                  className="bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] disabled:opacity-40 p-2.5 rounded-lg shadow-card transition shrink-0"
                  aria-label="Send Question"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        )}
          </m.aside>
        </>
      )}
    </AnimatePresence>
  );
};

export default AiDrawer;
