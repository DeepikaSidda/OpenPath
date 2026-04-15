import { useState, useRef, useEffect, useCallback } from 'react';
import Markdown from 'react-markdown';
import { chat } from '../api/client';
import type { ChatResponse } from '@openpath/shared';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  citations?: { resourceTitle: string; resourceId: string }[];
}

interface ChatPanelProps {
  courseId: string;
}

function getChatKey(courseId: string) {
  return `openpath_chat_${courseId}`;
}

function loadMessages(courseId: string): Message[] {
  try {
    const saved = sessionStorage.getItem(getChatKey(courseId));
    return saved ? (JSON.parse(saved) as Message[]) : [];
  } catch {
    return [];
  }
}

function saveMessages(courseId: string, messages: Message[]) {
  try {
    sessionStorage.setItem(getChatKey(courseId), JSON.stringify(messages));
  } catch { /* quota exceeded — ignore */ }
}

export default function ChatPanel({ courseId }: ChatPanelProps) {
  const [messages, setMessages] = useState<Message[]>(() => loadMessages(courseId));
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [panelWidth, setPanelWidth] = useState(380);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const isResizing = useRef(false);

  // Save messages to sessionStorage whenever they change
  useEffect(() => {
    saveMessages(courseId, messages);
  }, [courseId, messages]);

  // Reload messages if courseId changes
  useEffect(() => {
    setMessages(loadMessages(courseId));
  }, [courseId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleEndChat = useCallback(() => {
    setMessages([]);
    sessionStorage.removeItem(getChatKey(courseId));
  }, [courseId]);

  // Resize drag handlers
  const handleMouseDown = useCallback(() => {
    isResizing.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  useEffect(() => {
    function handleMouseMove(e: MouseEvent) {
      if (!isResizing.current) return;
      const newWidth = window.innerWidth - e.clientX;
      setPanelWidth(Math.max(280, Math.min(700, newWidth)));
    }
    function handleMouseUp() {
      if (isResizing.current) {
        isResizing.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
    }
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  async function handleSend() {
    const text = input.trim();
    if (!text || loading) return;

    const userMsg: Message = { role: 'user', content: text };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res: ChatResponse = await chat({ courseId, message: text });
      const assistantMsg: Message = {
        role: 'assistant',
        content: res.reply,
        citations: res.citations?.length ? res.citations : undefined,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: 'Sorry, something went wrong. Please try again.' },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  return (
    <aside className="chat-panel" style={{ width: panelWidth, minWidth: 280, maxWidth: 700 }} aria-label="AI Assistant">
      <div className="chat-resize-handle" onMouseDown={handleMouseDown} title="Drag to resize">
        <span className="chat-resize-grip">⋮</span>
      </div>
      <div className="chat-header">
        <span className="chat-icon" aria-hidden="true">🤖</span>
        <span className="chat-title">AI Assistant</span>
        {messages.length > 0 && (
          <button
            type="button"
            className="chat-end-button"
            onClick={handleEndChat}
            title="Clear chat history"
          >
            End Chat
          </button>
        )}
      </div>

      <div className="chat-messages">
        {messages.length === 0 && (
          <p className="chat-empty">Ask me anything about your course materials!</p>
        )}
        {messages.map((msg, i) => (
          <div key={i} className={`chat-bubble chat-bubble--${msg.role}`}>
            {msg.role === 'assistant' ? (
              <div className="chat-markdown"><Markdown>{msg.content}</Markdown></div>
            ) : (
              <p>{msg.content}</p>
            )}
            {msg.citations && msg.citations.length > 0 && (
              <div className="chat-citations">
                {msg.citations.map((c, j) => (
                  <span key={j} className="chat-citation-badge">{c.resourceTitle}</span>
                ))}
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="chat-bubble chat-bubble--assistant">
            <span className="spinner small" aria-label="Thinking…" />
            <span className="chat-thinking">Thinking…</span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="chat-input-area">
        <input
          type="text"
          className="chat-input"
          placeholder="Ask the AI assistant…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={loading}
          aria-label="Chat message"
        />
        <button
          type="button"
          className="chat-send"
          onClick={handleSend}
          disabled={loading || !input.trim()}
          aria-label="Send message"
        >
          ➤
        </button>
      </div>
    </aside>
  );
}
