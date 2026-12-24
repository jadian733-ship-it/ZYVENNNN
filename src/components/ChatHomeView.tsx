import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  Box,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FolderPlus,
  Image as ImageIcon,
  Layout,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wifi,
} from 'lucide-react';
import type { ProjectRecord } from '../../shared/types.ts';
import { shouldUseStandaloneAndroidEngine } from '../lib/androidLocalEngine.ts';
import type {
  AuditFinding,
  ChatArtifactCard,
  ChatChangeBadge,
  ChatMessageItem,
  ChatStepTrace,
  ReasoningEffort,
  ThinkingTraceBlock,
} from '../lib/api.ts';
import { downloadFile } from '../lib/download.ts';
import { getPuterState } from '../lib/puter.ts';

interface Props {
  threadId: string | null;
  messages: ChatMessageItem[];
  activeProject: ProjectRecord | null;
  onThreadUpdated: (threadId: string, projectId: string | null, messages: ChatMessageItem[]) => void;
  onOpenView: (view: string) => void;
}

const STARTER_PROMPTS = [
  {
    icon: FolderPlus,
    title: 'New Godot 4.8 RPG',
    prompt: 'Make a cyberpunk rain RPG in Godot 4.8 with a tactical rover 3D model, responsive HUD, and boss AI',
  },
  {
    icon: Box,
    title: '3D Prop + Scene',
    prompt: 'Create a medieval stone watchtower 3D model and add it straight into my game scene',
  },
  {
    icon: Layout,
    title: 'Polished Mobile HUD',
    prompt: 'Design a sunlit solarpunk main menu and combat HUD and wire it into my Godot project',
  },
  {
    icon: BookOpen,
    title: 'Learn .gf Shaders',
    prompt: 'Research and learn .gf mobile fragment shader optimization patterns for Godot 4.8 Android',
  },
];

function getWarmGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning. What are we building?';
  if (hour < 18) return 'Ready to build something great?';
  return 'Evening session. Let’s ship a game.';
}

function renderRichInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-[#F2EEE6]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={i} className="px-1.5 py-0.5 rounded-md bg-[#2E2C28] text-[#E6A28A] text-[12px] font-mono">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={i} className="italic text-[#EAE4D9]">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

function CodeBlockCard({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Fallback ignored silently
    }
  };

  return (
    <div className="my-2.5 bg-[#171614] border border-[#F2EEE6]/[0.09] rounded-2xl overflow-hidden shadow-lg shadow-black/20">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-[#1D1B19] border-b border-[#F2EEE6]/[0.06]">
        <span className="font-mono text-[10px] uppercase tracking-wider text-[#E59275]">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#ABA396] hover:text-[#F2EEE6] transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#6BA38A]" />
              <span className="text-[#9FD5BA]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[12px] leading-[1.6] font-mono text-[#EAE4D9] max-h-[380px]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Renders assistant replies as structured Markdown with copyable code block cards,
 * headings, bullet/numbered lists, bold, italic, and inline code — never raw dumped code.
 */
function RichMessageBody({ content }: { content: string }) {
  const blocks: Array<{ kind: 'text' | 'code'; value: string; lang?: string }> = [];
  const fenceRegex = /```([a-zA-Z0-9_+#.-]*)\r?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      blocks.push({ kind: 'text', value: content.slice(lastIndex, match.index) });
    }
    blocks.push({ kind: 'code', lang: match[1] || 'text', value: match[2].replace(/\n$/, '') });
    lastIndex = fenceRegex.lastIndex;
  }
  if (lastIndex < content.length) {
    blocks.push({ kind: 'text', value: content.slice(lastIndex) });
  }

  return (
    <div className="space-y-2 text-[15px] text-[#EAE4D9] leading-[1.68]">
      {blocks.map((block, bIdx) => {
        if (block.kind === 'code') {
          return <CodeBlockCard key={bIdx} language={block.lang || 'code'} code={block.value} />;
        }
        const lines = block.value.split(/\r?\n/);
        const rendered: Array<React.ReactNode> = [];
        let listBuffer: Array<{ ordered: boolean; text: string }> = [];

        const flushList = (keySuffix: number) => {
          if (!listBuffer.length) return;
          const ordered = listBuffer[0].ordered;
          const items = listBuffer.map((it, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderRichInline(it.text)}
            </li>
          ));
          rendered.push(
            ordered ? (
              <ol key={`ol-${bIdx}-${keySuffix}`} className="list-decimal list-inside space-y-1 pl-1 text-[#DDD6C8]">
                {items}
              </ol>
            ) : (
              <ul key={`ul-${bIdx}-${keySuffix}`} className="list-disc list-inside space-y-1 pl-1 text-[#DDD6C8]">
                {items}
              </ul>
            )
          );
          listBuffer = [];
        };

        lines.forEach((line, lIdx) => {
          const trimmed = line.trim();
          if (!trimmed) {
            flushList(lIdx);
            return;
          }
          const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
          if (heading) {
            flushList(lIdx);
            const cls =
              heading[1].length === 1
                ? 'font-editorial text-xl text-[#F2EEE6] pt-1'
                : 'text-sm font-semibold text-[#F2EEE6] pt-1';
            rendered.push(
              <div key={`h-${bIdx}-${lIdx}`} className={cls}>
                {renderRichInline(heading[2])}
              </div>
            );
            return;
          }
          const bullet = trimmed.match(/^[-*•]\s+(.+)$/);
          if (bullet) {
            if (listBuffer.length && listBuffer[0].ordered) flushList(lIdx);
            listBuffer.push({ ordered: false, text: bullet[1] });
            return;
          }
          const numbered = trimmed.match(/^\d+\.\s+(.+)$/);
          if (numbered) {
            if (listBuffer.length && !listBuffer[0].ordered) flushList(lIdx);
            listBuffer.push({ ordered: true, text: numbered[1] });
            return;
          }
          flushList(lIdx);
          rendered.push(<p key={`p-${bIdx}-${lIdx}`}>{renderRichInline(trimmed)}</p>);
        });
        flushList(lines.length);
        return <div key={bIdx} className="space-y-1.5">{rendered}</div>;
      })}
    </div>
  );
}

function ChangeRow({ change }: { change: ChatChangeBadge }) {
  if (change.kind === 'added') {
    return (
      <div className="flex items-start gap-2 px-2.5 py-1.5 rounded-lg bg-[#6BA38A]/10 border border-[#6BA38A]/25 text-xs">
        <Plus className="w-3.5 h-3.5 text-[#86C5A7] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <span className="font-mono text-[#9FD5BA] font-medium break-all">{change.filePath}</span>
          <span className="text-[#ABA396] ml-2">{change.detail}</span>
        </div>
      </div>
    );
  }
  if (change.kind === 'modified') {
    return (
      <div className="flex items-start gap-2 px-2.5 py-1.5 rounded-lg bg-[#D9A05B]/10 border border-[#D9A05B]/25 text-xs">
        <RefreshCw className="w-3.5 h-3.5 text-[#E5B87A] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <span className="font-mono text-[#F0CC98] font-medium break-all">{change.filePath}</span>
          <span className="text-[#ABA396] ml-2">{change.detail}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2 px-2.5 py-1.5 rounded-lg bg-[#C96B6B]/10 border border-[#C96B6B]/25 text-xs">
      <Minus className="w-3.5 h-3.5 text-[#E08A8A] shrink-0 mt-0.5" />
      <div className="min-w-0">
        <span className="font-mono text-[#EBA3A3] font-medium break-all">{change.filePath}</span>
        <span className="text-[#ABA396] ml-2">{change.detail}</span>
      </div>
    </div>
  );
}

function ArtifactCard({ art, onOpenView }: { art: ChatArtifactCard; onOpenView: (v: string) => void }) {
  const [dlState, setDlState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const icon =
    art.kind === 'project' ? FolderPlus :
    art.kind === 'model3d' ? Box :
    art.kind === 'image' ? ImageIcon :
    art.kind === 'ui-design' ? Layout :
    art.kind === 'godot-plugin' ? Smartphone :
    art.kind === 'research' ? BookOpen :
    art.kind === 'validation' ? ShieldCheck :
    FileCode2;
  const Icon = icon;

  const handleGet = async () => {
    if (!art.downloadUrl || dlState === 'saving') return;
    setDlState('saving');
    try {
      const slug = art.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'zyven-export';
      await downloadFile(art.downloadUrl, `${slug}.zip`);
      setDlState('saved');
      window.setTimeout(() => setDlState('idle'), 2200);
    } catch {
      setDlState('error');
      window.setTimeout(() => setDlState('idle'), 2600);
    }
  };

  return (
    <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl overflow-hidden animate-pop-in">
      {art.previewSvg && (
        <div className="bg-[#171614] border-b border-[#F2EEE6]/[0.06]">
          <img
            src={`data:image/svg+xml;utf8,${encodeURIComponent(art.previewSvg)}`}
            alt={art.title}
            className="w-full h-40 object-cover"
          />
        </div>
      )}
      {art.previewHtml && (
        <div className="bg-[#171614] border-b border-[#F2EEE6]/[0.06] h-40 overflow-hidden">
          <iframe
            title={art.title}
            sandbox=""
            srcDoc={art.previewHtml}
            className="w-full h-full border-0 pointer-events-none"
          />
        </div>
      )}
      <div className="p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#D97757]/15 text-[#E59275] flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#F2EEE6] truncate">{art.title}</div>
            <div className="text-[11px] text-[#ABA396] truncate">{art.subtitle}</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {art.kind === 'model3d' && (
            <button
              type="button"
              onClick={() => onOpenView('studio3d')}
              className="min-h-[30px] px-2.5 rounded-lg bg-[#2E2C28] hover:bg-[#3A3732] text-[#F2EEE6] text-[11px] font-medium"
            >
              View 3D
            </button>
          )}
          {art.kind === 'ui-design' && (
            <button
              type="button"
              onClick={() => onOpenView('imagestudio')}
              className="min-h-[30px] px-2.5 rounded-lg bg-[#2E2C28] hover:bg-[#3A3732] text-[#F2EEE6] text-[11px] font-medium"
            >
              Edit UI
            </button>
          )}
          {art.downloadUrl && (
            <button
              type="button"
              onClick={() => void handleGet()}
              className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                dlState === 'saved'
                  ? 'bg-[#6BA38A]/20 text-[#9FD5BA]'
                  : dlState === 'error'
                  ? 'bg-[#C96B6B]/20 text-[#EBA3A3]'
                  : 'bg-[#D97757]/15 hover:bg-[#D97757] hover:text-[#1F1E1C] text-[#E59275]'
              }`}
            >
              {dlState === 'saved' ? <Check className="w-3 h-3" /> : <Download className="w-3 h-3" />}
              <span>
                {dlState === 'saving'
                  ? 'Saving...'
                  : dlState === 'saved'
                  ? 'Saved'
                  : dlState === 'error'
                  ? 'Retry'
                  : 'Get'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function StepTraceDisclosure({ steps }: { steps: ChatStepTrace[] }) {
  const [open, setOpen] = useState(false);
  if (!steps.length) return null;
  return (
    <div className="mb-1.5">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 text-xs text-[#ABA396] hover:text-[#F2EEE6] transition-colors"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        <Sparkles className="w-3.5 h-3.5 text-[#D97757]" />
        <span>{steps.length} agents collaborated</span>
      </button>
      {open && (
        <div className="mt-2 pl-3 border-l border-[#F2EEE6]/10 space-y-1.5 animate-fade-up">
          {steps.map((s, idx) => (
            <div key={idx} className="flex items-start gap-2 text-xs">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#6BA38A] shrink-0 mt-0.5" />
              <div>
                <span className="font-medium text-[#F2EEE6]">{s.agentName}</span>
                <span className="text-[#7D766B] mx-1.5">·</span>
                <span className="text-[#ABA396]">{s.action}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const EFFORT_OPTIONS: Array<{ value: ReasoningEffort; label: string; hint: string }> = [
  { value: 'fast', label: 'Fast', hint: 'Quick response' },
  { value: 'balanced', label: 'Balanced', hint: 'Plan + execute' },
  { value: 'deep', label: 'Deep', hint: 'Audit + critique' },
  { value: 'max', label: 'Max', hint: 'Extended thinking' },
];

function EffortSelector({
  value,
  onChange,
  compact = false,
}: {
  value: ReasoningEffort;
  onChange: (next: ReasoningEffort) => void;
  compact?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label="Reasoning effort"
      className={`inline-flex items-center gap-0.5 rounded-full bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] p-0.5 ${
        compact ? 'text-[10px]' : 'text-[11px]'
      }`}
    >
      <Brain className={`${compact ? 'w-3 h-3 ml-1.5 mr-0.5' : 'w-3.5 h-3.5 ml-2 mr-0.5'} text-[#D97757] shrink-0`} />
      {EFFORT_OPTIONS.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            title={opt.hint}
            onClick={() => onChange(opt.value)}
            className={`${
              compact ? 'px-2 py-0.5' : 'px-2.5 py-1'
            } rounded-full font-medium transition-colors whitespace-nowrap ${
              active
                ? 'bg-[#D97757]/20 text-[#F0B099] border border-[#D97757]/35'
                : 'text-[#8D867A] hover:text-[#EAE4D9] border border-transparent'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function ThinkingTraceDisclosure({
  blocks,
  effort,
}: {
  blocks: ThinkingTraceBlock[];
  effort?: ReasoningEffort;
}) {
  const [open, setOpen] = useState(false);
  if (!blocks.length) return null;
  const totalSec = (blocks.reduce((sum, b) => sum + (b.durationMs || 0), 0) / 1000).toFixed(1);
  const effortLabel = (effort || 'deep').toUpperCase();

  return (
    <div className="mb-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 text-xs text-[#ABA396] hover:text-[#F2EEE6] transition-colors"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        <Brain className="w-3.5 h-3.5 text-[#D97757]" />
        <span>
          Thought for {totalSec}s <span className="text-[#7D766B]">·</span>{' '}
          <span className="text-[#E59275] font-medium tracking-wide text-[10px]">{effortLabel}</span>
        </span>
      </button>
      {open && (
        <div className="mt-2 ml-1.5 pl-3.5 border-l border-[#D97757]/30 space-y-2 animate-fade-up">
          {blocks.map((b, idx) => (
            <div key={idx} className="bg-[#272522]/70 border border-[#F2EEE6]/[0.06] rounded-xl p-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-[#F2EEE6]">{b.title}</span>
                <span className="font-mono text-[#7D766B] text-[10px] shrink-0">{b.durationMs}ms</span>
              </div>
              <p className="text-xs text-[#B5AEA2] leading-relaxed">{b.content}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AuditFindingsPanel({ findings }: { findings: AuditFinding[] }) {
  const [open, setOpen] = useState(true);
  if (!findings.length) return null;

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warnCount = findings.filter((f) => f.severity === 'warning').length;

  return (
    <div className="bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#2E2C28]/60 transition-colors"
      >
        <div className="flex items-center gap-2 text-xs">
          <AlertTriangle
            className={`w-3.5 h-3.5 shrink-0 ${
              errorCount > 0 ? 'text-[#E08A8A]' : warnCount > 0 ? 'text-[#E5B87A]' : 'text-[#ABA396]'
            }`}
          />
          <span className="font-semibold text-[#F2EEE6]">Root-Cause Audit</span>
          <span className="text-[11px] text-[#ABA396]">
            {errorCount > 0 && <span className="text-[#E08A8A] mr-1.5">{errorCount} error{errorCount === 1 ? '' : 's'}</span>}
            {warnCount > 0 && <span className="text-[#E5B87A] mr-1.5">{warnCount} warning{warnCount === 1 ? '' : 's'}</span>}
          </span>
        </div>
        {open ? <ChevronDown className="w-3.5 h-3.5 text-[#7D766B]" /> : <ChevronRight className="w-3.5 h-3.5 text-[#7D766B]" />}
      </button>
      {open && (
        <div className="border-t border-[#F2EEE6]/[0.06] divide-y divide-[#F2EEE6]/[0.05]">
          {findings.slice(0, 8).map((f, idx) => {
            const color =
              f.severity === 'error'
                ? 'text-[#E08A8A] bg-[#C96B6B]/10 border-[#C96B6B]/25'
                : f.severity === 'warning'
                ? 'text-[#E5B87A] bg-[#D9A05B]/10 border-[#D9A05B]/25'
                : 'text-[#ABA396] bg-[#F2EEE6]/[0.04] border-[#F2EEE6]/[0.1]';
            return (
              <div key={idx} className="px-3.5 py-2.5 text-xs space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${color}`}>
                    {f.severity}
                  </span>
                  <span className="font-mono text-[#EAE4D9] text-[11px] break-all">
                    {f.filePath}
                    {f.line ? `:${f.line}` : ''}
                  </span>
                </div>
                <div className="text-[#C7C0B4]">{f.message}</div>
                <div className="text-[11px] text-[#8D867A]">Fix: {f.suggestion}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ChatHomeView({ threadId, messages, activeProject, onThreadUpdated, onOpenView }: Props) {
  const [input, setInput] = useState('');
  const [effort, setEffort] = useState<ReasoningEffort>('deep');
  const [sending, setSending] = useState(false);
  const [liveFeed, setLiveFeed] = useState<Array<{ phase: string; label: string; agentName?: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [aiStatusLabel, setAiStatusLabel] = useState<string>(() =>
    shouldUseStandaloneAndroidEngine() ? 'Local · Connect AI' : 'Studio Online'
  );
  const [aiStatusOnline, setAiStatusOnline] = useState<boolean>(() => !shouldUseStandaloneAndroidEngine());
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void getPuterState().then((st) => {
      if (st.signedIn) {
        setAiStatusLabel(`Puter · ${st.username || 'Online'}`);
        setAiStatusOnline(true);
      } else if (!shouldUseStandaloneAndroidEngine()) {
        setAiStatusLabel('Studio Online');
        setAiStatusOnline(true);
      }
    });
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, liveFeed.length, sending]);

  const sendMessage = async (textOverride?: string) => {
    const content = (textOverride ?? input).trim();
    if (!content || sending) return;

    setInput('');
    setSending(true);
    setError(null);
    setLiveFeed([{ phase: 'start', label: 'Waking multi-agent team...', agentName: 'ZYVEN' }]);

    const optimisticUser: ChatMessageItem = {
      id: `temp_${Date.now()}`,
      threadId: threadId ?? 'new',
      role: 'user',
      content,
      metadata: {},
      createdAt: new Date().toISOString(),
    };
    const baseMessages = [...messages, optimisticUser];
    if (threadId) onThreadUpdated(threadId, activeProject?.id ?? null, baseMessages);

    try {
      let receivedDone = false;
      const payload = JSON.stringify({
        threadId: threadId ?? undefined,
        projectId: activeProject?.id ?? null,
        message: content,
        reasoningEffort: effort,
      });

      try {
        const resp = await fetch('/api/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        });
        if (resp.ok && resp.body) {
          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split('\n\n');
            buffer = blocks.pop() ?? '';

            for (const block of blocks) {
              const eventMatch = block.match(/^event:\s*(.+)$/m);
              const dataMatch = block.match(/^data:\s*(.+)$/m);
              if (!eventMatch || !dataMatch) continue;
              const evType = eventMatch[1].trim();
              const data = JSON.parse(dataMatch[1]);

              if (evType === 'progress') {
                setLiveFeed((prev) => [...prev, { phase: data.phase, label: data.label, agentName: data.agentName }]);
              } else if (evType === 'done') {
                receivedDone = true;
                onThreadUpdated(
                  data.threadId,
                  data.project?.id ?? activeProject?.id ?? null,
                  [...messages, data.userMessage, data.assistantMessage]
                );
              } else if (evType === 'error') {
                throw new Error(data.message || 'Chat orchestration failed.');
              }
            }
          }
        }
      } catch (streamErr) {
        if (receivedDone) throw streamErr;
      }

      if (!receivedDone) {
        setLiveFeed((prev) => [...prev, { phase: 'fallback', label: 'Finishing reply...', agentName: 'ZYVEN' }]);
        const fallbackResp = await fetch('/api/chat/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        });
        if (!fallbackResp.ok) {
          throw new Error(`Chat server returned HTTP ${fallbackResp.status}`);
        }
        const data = await fallbackResp.json();
        onThreadUpdated(
          data.threadId,
          data.project?.id ?? activeProject?.id ?? null,
          [...messages, data.userMessage, data.assistantMessage]
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
      setLiveFeed([]);
    }
  };

  const isEmpty = messages.length === 0 && !sending;

  return (
    <div className="flex flex-col min-h-[calc(100vh-116px)] lg:min-h-[calc(100vh-92px)] max-w-[820px] mx-auto w-full">
      {isEmpty ? (
        <div className="flex-1 flex flex-col items-center justify-center py-8 px-2 animate-fade-up">
          <div className="relative mb-5">
            <div className="absolute inset-0 rounded-2xl bg-[#D97757]/25 blur-xl" />
            <div className="relative w-12 h-12 rounded-2xl bg-gradient-to-br from-[#D97757]/25 to-[#272522] border border-[#D97757]/40 flex items-center justify-center shadow-lg">
              <Sparkles className="w-5 h-5 text-[#F0B099]" />
            </div>
          </div>

          <h1 className="font-editorial text-3xl sm:text-4xl font-normal text-[#F2EEE6] text-center tracking-tight">
            {getWarmGreeting()}
          </h1>
          <p className="text-sm text-[#ABA396] text-center mt-2.5 max-w-md leading-relaxed">
            Describe your game, shader, 3D prop, or HUD. ZYVEN builds the files and packages everything cleanly for Godot 4.8 mobile.
          </p>

          <button
            type="button"
            onClick={() => onOpenView('connect')}
            className={`mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border transition-colors ${
              aiStatusOnline
                ? 'bg-[#6BA38A]/10 border-[#6BA38A]/30 text-[#9FD5BA] hover:bg-[#6BA38A]/20'
                : 'bg-[#272522] border-[#D97757]/30 text-[#F0B099] hover:border-[#D97757]/60'
            }`}
          >
            <Wifi className="w-3 h-3" />
            <span>{aiStatusLabel}</span>
          </button>

          {/* Centered Floating Composer */}
          <div className="w-full max-w-[680px] mt-7">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
              className="bg-[#272522] border border-[#F2EEE6]/[0.1] rounded-3xl p-3 shadow-2xl shadow-black/25 focus-within:border-[#D97757]/55 transition-colors"
            >
              <textarea
                rows={3}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder="Tell ZYVEN to build a game, sculpt a 3D prop, design a HUD, or write a .gf shader..."
                className="w-full bg-transparent resize-none px-2.5 py-1.5 text-[15px] text-[#F2EEE6] placeholder-[#7D766B] focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 px-1">
                <EffortSelector value={effort} onChange={setEffort} />
                <button
                  type="submit"
                  disabled={!input.trim() || sending}
                  aria-label="Send message"
                  className="w-9 h-9 rounded-full bg-[#D97757] hover:bg-[#C46345] active:scale-95 disabled:opacity-40 text-[#1F1E1C] flex items-center justify-center transition-all shrink-0"
                >
                  <ArrowUp className="w-4 h-4 stroke-[2.4]" />
                </button>
              </div>
            </form>

            {/* Clean 2x2 Starter Prompts */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-4">
              {STARTER_PROMPTS.map((s) => {
                const Icon = s.icon;
                return (
                  <button
                    key={s.title}
                    type="button"
                    onClick={() => void sendMessage(s.prompt)}
                    className="text-left p-3.5 rounded-2xl bg-[#272522]/75 hover:bg-[#2E2C28] active:scale-[0.99] border border-[#F2EEE6]/[0.06] hover:border-[#D97757]/35 transition-all group"
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#F2EEE6]">
                      <Icon className="w-3.5 h-3.5 text-[#D97757] group-hover:scale-110 transition-transform" />
                      <span>{s.title}</span>
                    </div>
                    <p className="text-[11px] text-[#ABA396] mt-1 line-clamp-2 leading-relaxed">{s.prompt}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1 space-y-6 pb-6 pt-2">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`animate-fade-up ${msg.role === 'user' ? 'flex justify-end' : ''}`}
              >
                {msg.role === 'user' ? (
                  <div className="max-w-[85%] bg-[#2E2C28] border border-[#F2EEE6]/[0.08] rounded-3xl rounded-br-lg px-4 py-3 text-[15px] text-[#F2EEE6] leading-relaxed shadow-sm">
                    {msg.content}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-lg bg-[#D97757]/15 border border-[#D97757]/30 flex items-center justify-center shrink-0">
                        <Sparkles className="w-3 h-3 text-[#E59275]" />
                      </div>
                      <span className="text-xs font-semibold text-[#F2EEE6]">ZYVEN</span>
                      {activeProject && (
                        <span className="text-[11px] text-[#7D766B] truncate">· {activeProject.name}</span>
                      )}
                    </div>

                    <div className="flex flex-col gap-0.5 pl-1">
                      {msg.metadata.thinkingTrace && msg.metadata.thinkingTrace.length > 0 && (
                        <ThinkingTraceDisclosure
                          blocks={msg.metadata.thinkingTrace}
                          effort={msg.metadata.reasoningEffort}
                        />
                      )}
                      {msg.metadata.steps && msg.metadata.steps.length > 0 && (
                        <StepTraceDisclosure steps={msg.metadata.steps} />
                      )}
                    </div>

                    <RichMessageBody content={msg.content} />

                    {msg.metadata.auditFindings && msg.metadata.auditFindings.length > 0 && (
                      <AuditFindingsPanel findings={msg.metadata.auditFindings} />
                    )}

                    {msg.metadata.changes && msg.metadata.changes.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <div className="text-[11px] uppercase tracking-wider text-[#7D766B] font-medium">
                          Workspace Changes
                        </div>
                        <div className="space-y-1">
                          {msg.metadata.changes.slice(0, 8).map((c, idx) => (
                            <ChangeRow key={idx} change={c} />
                          ))}
                        </div>
                      </div>
                    )}

                    {msg.metadata.artifacts && msg.metadata.artifacts.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 items-start gap-3 pt-1">
                        {msg.metadata.artifacts.map((art, idx) => (
                          <ArtifactCard key={idx} art={art} onOpenView={onOpenView} />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {sending && (
              <div className="bg-[#272522] border border-[#D97757]/30 rounded-2xl p-4 space-y-2.5 animate-fade-up">
                <div className="flex items-center gap-2 text-xs font-medium text-[#E59275]">
                  <span className="inline-flex gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D97757] thinking-dot" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D97757] thinking-dot" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D97757] thinking-dot" />
                  </span>
                  <span>Agents working live...</span>
                </div>
                <div className="space-y-1.5">
                  {liveFeed.map((ev, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs text-[#ABA396]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#6BA38A] shrink-0" />
                      {ev.agentName && <span className="text-[#F2EEE6] font-medium">{ev.agentName}:</span>}
                      <span className="truncate">{ev.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {error && (
              <div className="bg-[#C96B6B]/10 border border-[#C96B6B]/30 rounded-2xl px-4 py-3 text-xs text-[#EBA3A3]">
                {error}
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="sticky bottom-16 lg:bottom-4 bg-[#272522] border border-[#F2EEE6]/[0.1] rounded-3xl p-2.5 shadow-xl shadow-black/30 space-y-1.5 focus-within:border-[#D97757]/55 transition-colors"
          >
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder="Ask ZYVEN to add a boss AI, design a menu, sculpt a 3D prop, or learn .gf..."
              className="w-full bg-transparent resize-none px-3 py-1.5 text-[14px] text-[#F2EEE6] placeholder-[#7D766B] focus:outline-none max-h-32"
            />
            <div className="flex items-center justify-between gap-2 px-1">
              <EffortSelector value={effort} onChange={setEffort} compact />
              <button
                type="submit"
                disabled={!input.trim() || sending}
                aria-label="Send message"
                className="w-8 h-8 rounded-full bg-[#D97757] hover:bg-[#C46345] active:scale-95 disabled:opacity-40 text-[#1F1E1C] flex items-center justify-center shrink-0 transition-all"
              >
                <ArrowUp className="w-4 h-4 stroke-[2.4]" />
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
