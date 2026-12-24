import { useCallback, useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, Cpu, Play, Search } from 'lucide-react';
import type { ProjectRecord } from '../../shared/types.ts';
import { api, type LearnedKnowledgeItem, type MegaSkillItem } from '../lib/api.ts';

interface Props {
  activeProject: ProjectRecord | null;
  onRefreshOverview: () => void;
}

export function MegaSkillsView({ activeProject, onRefreshOverview }: Props) {
  const [tab, setTab] = useState<'skills' | 'research'>('skills');

  // 120K Skill Engine state
  const [total, setTotal] = useState(120000);
  const [matched, setMatched] = useState(120000);
  const [items, setItems] = useState<MegaSkillItem[]>([]);
  const [engines, setEngines] = useState<Array<{ id: string; label: string }>>([]);
  const [genres, setGenres] = useState<string[]>([]);
  const [tiers, setTiers] = useState<Array<{ id: string; label: string }>>([]);
  const [query, setQuery] = useState('');
  const [engine, setEngine] = useState('godot-4.8');
  const [genre, setGenre] = useState('All');
  const [tier, setTier] = useState('All');
  const [runningId, setRunningId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Research & Learn (.gf / .gd / .gdshader) state
  const [knowledge, setKnowledge] = useState<LearnedKnowledgeItem[]>([]);
  const [topic, setTopic] = useState('');
  const [sourceExt, setSourceExt] = useState('.gf');
  const [summary, setSummary] = useState('');
  const [snippet, setSnippet] = useState('');
  const [savingKnow, setSavingKnow] = useState(false);

  useEffect(() => {
    void api.getMegaMeta().then((m) => {
      setTotal(m.total);
      setEngines(m.engines);
      setGenres(m.genres);
      setTiers(m.tiers);
    }).catch(() => {});
    void api.getLearnedKnowledge().then((r) => setKnowledge(r.items)).catch(() => {});
  }, []);

  const runSearch = useCallback(async () => {
    const res = await api.searchMegaSkills({ q: query, engine, genre, tier, limit: 24 });
    setItems(res.items);
    setMatched(res.matchedEstimate);
  }, [query, engine, genre, tier]);

  useEffect(() => {
    void runSearch();
  }, [runSearch]);

  const handleRunSkill = async (item: MegaSkillItem) => {
    if (!activeProject) return;
    setRunningId(item.id);
    setNotice(null);
    try {
      const res = await api.runMegaSkill(activeProject.id, item.id);
      setNotice(res.summary);
      onRefreshOverview();
    } finally {
      setRunningId(null);
    }
  };

  const handleSaveKnowledge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || !summary.trim()) return;
    setSavingKnow(true);
    try {
      const res = await api.saveLearnedKnowledge({ topic, sourceExt, summary, snippet });
      setKnowledge((prev) => [res.item, ...prev]);
      setTopic('');
      setSummary('');
      setSnippet('');
      setNotice(`Saved "${res.item.topic}" (${res.item.sourceExt}) to persistent AI memory.`);
    } finally {
      setSavingKnow(false);
    }
  };

  return (
    <div className="space-y-5 animate-fade-up">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl font-normal text-[#F2EEE6]">
            {total.toLocaleString()}+ Executable Game-Dev Skills
          </h1>
          <p className="text-sm text-[#ABA396] mt-1">
            Real runnable code generators across Godot 4.8, Unity, Unreal, Bevy, Three.js, Phaser, Love2D, and C++ — plus persistent .gf research memory.
          </p>
        </div>

        <div className="inline-flex p-1 bg-[#171614] border border-[#F2EEE6]/[0.07] rounded-2xl shrink-0">
          <button
            type="button"
            onClick={() => setTab('skills')}
            className={`min-h-[34px] px-4 rounded-xl text-xs font-medium flex items-center gap-2 ${
              tab === 'skills' ? 'bg-[#D97757] text-[#1F1E1C]' : 'text-[#ABA396] hover:text-[#F2EEE6]'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>120K Engine</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('research')}
            className={`min-h-[34px] px-4 rounded-xl text-xs font-medium flex items-center gap-2 ${
              tab === 'research' ? 'bg-[#D97757] text-[#1F1E1C]' : 'text-[#ABA396] hover:text-[#F2EEE6]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Learn .gf</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="bg-[#6BA38A]/10 border border-[#6BA38A]/30 rounded-2xl px-4 py-3 text-xs text-[#9FD5BA] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {tab === 'skills' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
            <div className="relative md:col-span-1">
              <Search className="w-4 h-4 text-[#7D766B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search or enter ID..."
                className="w-full min-h-[40px] pl-9 pr-3 bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-xl text-xs text-[#F2EEE6] placeholder-[#7D766B] focus:outline-none focus:border-[#D97757]/50"
              />
            </div>
            <select
              value={engine}
              onChange={(e) => setEngine(e.target.value)}
              className="min-h-[40px] px-3 bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-xl text-xs text-[#F2EEE6]"
            >
              <option value="All">All Engines (10)</option>
              {engines.map((en) => (
                <option key={en.id} value={en.id}>{en.label}</option>
              ))}
            </select>
            <select
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              className="min-h-[40px] px-3 bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-xl text-xs text-[#F2EEE6]"
            >
              <option value="All">All Genres (20)</option>
              {genres.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
            <select
              value={tier}
              onChange={(e) => setTier(e.target.value)}
              className="min-h-[40px] px-3 bg-[#272522] border border-[#F2EEE6]/[0.08] rounded-xl text-xs text-[#F2EEE6]"
            >
              <option value="All">All Perf Tiers (5)</option>
              {tiers.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </div>

          <div className="text-xs font-mono text-[#7D766B]">
            Showing {items.length} of {matched.toLocaleString()} matching executable modules
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {items.map((item) => (
              <div key={item.id} className="bg-[#272522] border border-[#F2EEE6]/[0.07] rounded-2xl p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] text-[#E59275]">{item.code}</span>
                    <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-[#171614] text-[#ABA396]">
                      {item.engineLabel}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-[#F2EEE6]">{item.system}</div>
                  <div className="text-xs text-[#ABA396]">{item.genre} · {item.tierLabel}</div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F2EEE6]/[0.06]">
                  <span className="font-mono text-[10px] text-[#7D766B] truncate">.{item.ext}</span>
                  <button
                    type="button"
                    disabled={!activeProject || runningId === item.id}
                    onClick={() => void handleRunSkill(item)}
                    className="min-h-[30px] px-3 rounded-lg bg-[#D97757]/15 hover:bg-[#D97757] hover:text-[#1F1E1C] disabled:opacity-40 text-[#E59275] text-[11px] font-semibold flex items-center gap-1 transition-colors"
                  >
                    <Play className="w-3 h-3" />
                    <span>{runningId === item.id ? 'Writing...' : 'Execute'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'research' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={(e) => void handleSaveKnowledge(e)} className="bg-[#272522] border border-[#F2EEE6]/[0.07] rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#F2EEE6]">Teach ZYVEN (.gf / .gd / .gdshader)</h2>
            <p className="text-xs text-[#ABA396]">
              Store grammar rules, shader snippets, or custom conventions. Every future chat turn automatically recalls them.
            </p>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Topic name"
                className="col-span-2 min-h-[38px] px-3 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-xs text-[#F2EEE6]"
              />
              <select
                value={sourceExt}
                onChange={(e) => setSourceExt(e.target.value)}
                className="min-h-[38px] px-3 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-xs text-[#F2EEE6]"
              >
                <option value=".gf">.gf</option>
                <option value=".gd">.gd</option>
                <option value=".gdshader">.gdshader</option>
                <option value=".tscn">.tscn</option>
                <option value=".glsl">.glsl</option>
              </select>
            </div>
            <textarea
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="What rules or lessons should the AI remember?"
              className="w-full p-3 bg-[#1F1E1C] border border-[#F2EEE6]/[0.08] rounded-xl text-xs text-[#F2EEE6]"
            />
            <textarea
              rows={4}
              value={snippet}
              onChange={(e) => setSnippet(e.target.value)}
              placeholder="Optional .gf / .gd reference snippet..."
              className="w-full p-3 bg-[#171614] border border-[#F2EEE6]/[0.08] rounded-xl text-xs font-mono text-[#E6A28A]"
            />
            <button
              type="submit"
              disabled={savingKnow || !topic.trim() || !summary.trim()}
              className="min-h-[38px] px-4 rounded-xl bg-[#D97757] hover:bg-[#C46345] disabled:opacity-40 text-[#1F1E1C] text-xs font-semibold"
            >
              {savingKnow ? 'Saving...' : 'Save to AI Memory'}
            </button>
          </form>

          <div className="space-y-3">
            <div className="text-xs font-medium text-[#ABA396]">Learned Knowledge ({knowledge.length})</div>
            {knowledge.length === 0 ? (
              <div className="bg-[#272522] border border-[#F2EEE6]/[0.07] rounded-2xl p-5 text-xs text-[#7D766B]">
                No custom rules saved yet. Ask ZYVEN in Chat to &ldquo;Research and learn .gf patterns&rdquo; or add one on the left.
              </div>
            ) : (
              knowledge.map((k) => (
                <div key={k.id} className="bg-[#272522] border border-[#F2EEE6]/[0.07] rounded-2xl p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F2EEE6]">{k.topic}</span>
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#D97757]/15 text-[#E59275]">{k.sourceExt}</span>
                  </div>
                  <p className="text-xs text-[#ABA396] leading-relaxed">{k.summary}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
