import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Pause, Play, Sparkles, XCircle } from 'lucide-react';
import type {
  AgentProfile,
  ApprovalRecord,
  PermissionMode,
  ProjectRecord,
  StudioSettings,
  TaskRecord,
  TaskStepRecord,
} from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { generatePlanWithPuter, getPuterState, signInPuter, type PuterBridgeState } from '../lib/puter.ts';

interface Props {
  project: ProjectRecord;
  settings: StudioSettings;
  pendingApprovals: ApprovalRecord[];
  onChangeMode: (mode: PermissionMode) => Promise<void>;
  onRefreshOverview: () => void;
}

export function AgentsView({ project, settings, pendingApprovals, onChangeMode, onRefreshOverview }: Props) {
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [readyIds, setReadyIds] = useState<string[]>([]);
  const [conflicts, setConflicts] = useState<Array<{ file: string; taskIds: string[]; taskTitles: string[] }>>([]);
  const [goal, setGoal] = useState('');
  const [plannerProvider, setPlannerProvider] = useState<'gemini' | 'puter' | 'local-template'>(settings.defaultProvider);
  const [puterModel, setPuterModel] = useState<string>('auto');
  const [puterState, setPuterState] = useState<PuterBridgeState>({ sdkLoaded: false, signedIn: false, username: null });
  const [planning, setPlanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeStepsTask, setActiveStepsTask] = useState<string | null>(null);
  const [steps, setSteps] = useState<TaskStepRecord[]>([]);
  const [reviewFindings, setReviewFindings] = useState<Array<{ severity: string; title: string; detail: string; recommendation: string }> | null>(null);
  const [reviewMeta, setReviewMeta] = useState<string | null>(null);
  const [section, setSection] = useState<'queue' | 'team' | 'approvals'>('queue');

  const loadData = async () => {
    try {
      const [aRes, tRes] = await Promise.all([api.getAgents(project.id), api.getTasks(project.id)]);
      setAgents(aRes.agents);
      setTasks(tRes.tasks);
      setReadyIds(tRes.readyTaskIds);
      setConflicts(tRes.conflicts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load agents/tasks.');
    }
  };

  useEffect(() => {
    void loadData();
    const timer = window.setTimeout(() => {
      void getPuterState().then(setPuterState);
    }, 150);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  const handlePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (goal.trim().length < 4) return;
    setPlanning(true);
    setError(null);
    setNotice(null);
    try {
      if (plannerProvider === 'puter') {
        let current = await getPuterState();
        if (!current.sdkLoaded) {
          throw new Error('Puter.js SDK is not loaded in this browser. Check connectivity or choose Gemini/Local.');
        }
        if (!current.signedIn) {
          current = await signInPuter();
          setPuterState(current);
        }
        const started = Date.now();
        try {
          const drafts = await generatePlanWithPuter({
            projectName: project.name,
            engine: project.engine,
            genre: project.genre,
            goal: goal.trim(),
            model: puterModel,
          });
          await api.logPuterRequest({
            model: puterModel,
            projectId: project.id,
            status: 'ok',
            durationMs: Date.now() - started,
          });
          const res = await api.createTasksBulk(project.id, {
            providerUsed: 'puter',
            model: puterModel,
            tasks: drafts,
          });
          setGoal('');
          setNotice(`Created ${res.created.length} dependency-ordered task(s) via Puter.js (${puterModel}).`);
        } catch (puterErr) {
          await api.logPuterRequest({
            model: puterModel,
            projectId: project.id,
            status: 'error',
            errorMessage: puterErr instanceof Error ? puterErr.message : String(puterErr),
            durationMs: Date.now() - started,
          });
          throw puterErr;
        }
      } else {
        const res = await api.planTasks(project.id, goal.trim(), plannerProvider);
        setGoal('');
        setNotice(
          `Created ${res.created.length} dependency-ordered task(s) via ${res.providerUsed}${res.notice ? ` — ${res.notice}` : ''}`
        );
      }
      await loadData();
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Planning failed.');
    } finally {
      setPlanning(false);
    }
  };

  const handleTaskAction = async (taskId: string, action: 'run' | 'pause' | 'resume' | 'cancel') => {
    setError(null);
    setNotice(null);
    try {
      if (action === 'run') {
        const res = await api.runTask(taskId);
        if (res.status === 'waiting_approval') {
          setNotice('ASSISTED mode paused execution and added a request to the Approvals queue.');
        } else if (res.task?.outputSummary) {
          setNotice(res.task.outputSummary);
        }
      } else if (action === 'pause') {
        await api.pauseTask(taskId);
      } else if (action === 'resume') {
        await api.resumeTask(taskId);
      } else {
        await api.cancelTask(taskId);
      }
      await loadData();
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Task action failed.');
    }
  };

  const handleInspectSteps = async (taskId: string) => {
    if (activeStepsTask === taskId) {
      setActiveStepsTask(null);
      setSteps([]);
      return;
    }
    const res = await api.getTaskSteps(taskId);
    setActiveStepsTask(taskId);
    setSteps(res.steps);
  };

  const handleDirectorReview = async () => {
    setError(null);
    try {
      const res = await api.directorReview(project.id);
      setReviewFindings(res.findings);
      setReviewMeta(`${res.providerUsed}${res.notice ? ` · ${res.notice}` : ''}`);
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review failed.');
    }
  };

  const handleResolveApproval = async (id: string, decision: 'approved' | 'rejected') => {
    setError(null);
    try {
      await api.resolveApproval(id, decision);
      await loadData();
      onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resolve approval.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#F1F5F9]">Agents &amp; Task Orchestration</h1>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            {agents.length} specialist agents · shared project context · persistent SQLite task queue
          </p>
        </div>

        {/* Permission Mode Selector */}
        <div className="flex items-center gap-1 p-1 bg-[#0E121A] border border-white/[0.06] rounded-2xl self-start">
          {(['ASSISTED', 'AUTONOMOUS', 'DIRECTOR'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => void onChangeMode(mode)}
              className={`min-h-[34px] px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                settings.permissionMode === mode
                  ? 'bg-amber-500 text-[#090C11]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-5 border-b border-white/[0.06] text-sm">
        {([
          ['queue', `Task Queue (${tasks.length})`],
          ['team', `Agent Team (${agents.length})`],
          ['approvals', `Approvals (${pendingApprovals.length})`],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSection(key)}
            className={`pb-3 border-b-2 transition-colors whitespace-nowrap text-xs sm:text-sm font-medium ${
              section === key ? 'border-amber-500 text-[#F1F5F9]' : 'border-transparent text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {notice && <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 rounded-2xl px-4 py-2.5">{notice}</p>}
      {error && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/25 rounded-2xl px-4 py-2.5">{error}</p>}

      {conflicts.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/25 rounded-2xl p-4 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-200 space-y-1">
            <div className="font-semibold">File conflict detected between active tasks</div>
            {conflicts.map((c) => (
              <div key={c.file}>
                <span className="font-mono">{c.file}</span> targeted by: {c.taskTitles.join(', ')}
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'queue' && (
        <div className="space-y-6">
          {/* Task Planner Form */}
          <form onSubmit={handlePlan} className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Plan Next Milestone</h2>
              <button
                type="button"
                onClick={() => void handleDirectorReview()}
                className="min-h-[36px] px-3 text-xs font-medium bg-[#131823] hover:bg-[#1A2130] border border-white/[0.06] text-[#F1F5F9] rounded-2xl flex items-center gap-1.5 self-start sm:self-auto"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Creative Director Review
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="Describe a feature or milestone (e.g. Add save/load, ambient dust VFX, and mobile HUD)"
                aria-label="Describe milestone goal"
                className="flex-1 min-h-[44px] px-3.5 py-2 text-sm bg-[#090C11] border border-white/[0.08] rounded-2xl text-[#F1F5F9] placeholder:text-[#64748B]"
              />
              <select
                value={plannerProvider}
                onChange={(e) => setPlannerProvider(e.target.value as 'gemini' | 'puter' | 'local-template')}
                aria-label="Task planner provider"
                className="min-h-[44px] px-3 py-2 text-xs bg-[#090C11] border border-white/[0.08] rounded-2xl text-[#F1F5F9]"
              >
                <option value="gemini">Gemini API (server)</option>
                <option value="puter">Puter.js (browser AI)</option>
                <option value="local-template">Local planner (offline)</option>
              </select>
              {plannerProvider === 'puter' && (
                <select
                  value={puterModel}
                  onChange={(e) => setPuterModel(e.target.value)}
                  aria-label="Puter model"
                  className="min-h-[44px] px-3 py-2 text-xs bg-[#090C11] border border-white/[0.08] rounded-2xl text-[#F1F5F9]"
                >
                  <option value="auto">Auto</option>
                  <option value="openai/gpt-4o-mini">gpt-4o-mini</option>
                  <option value="anthropic/claude-sonnet-4">claude-sonnet-4</option>
                </select>
              )}
              <button
                type="submit"
                disabled={planning || goal.trim().length < 4}
                className="min-h-[44px] px-5 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-2xl disabled:opacity-40 whitespace-nowrap"
              >
                {planning ? 'Planning...' : 'Generate Plan'}
              </button>
            </div>
            {plannerProvider === 'puter' && (
              <div className="text-xs text-[#94A3B8] flex items-center justify-between gap-2">
                <span>
                  {puterState.signedIn
                    ? `Puter connected as ${puterState.username}.`
                    : puterState.sdkLoaded
                      ? 'Generating a plan will prompt you to sign in with Puter.'
                      : 'Puter.js SDK not loaded yet (blocked or offline).'}
                </span>
              </div>
            )}
          </form>

          {reviewFindings && (
            <div className="bg-[#0E121A] border border-white/[0.08] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#F1F5F9]">Creative Director Findings</h3>
                <span className="text-xs text-[#94A3B8]">{reviewMeta}</span>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {reviewFindings.map((f, i) => (
                  <div key={i} className="py-3 space-y-1">
                    <div className="text-xs font-mono text-amber-400">{f.severity.toUpperCase()}</div>
                    <div className="text-sm font-medium text-[#F1F5F9]">{f.title}</div>
                    <div className="text-xs text-[#94A3B8]">{f.detail}</div>
                    <div className="text-xs text-[#F1F5F9]/90">Next: {f.recommendation}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Task List */}
          <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
            {tasks.length === 0 ? (
              <div className="p-6 text-sm text-[#94A3B8]">No tasks queued yet. Generate a dependency plan above.</div>
            ) : (
              tasks.map((task) => {
                const isReady = readyIds.includes(task.id);
                return (
                  <div key={task.id} className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="text-xs font-mono text-[#94A3B8] flex flex-wrap items-center gap-2">
                          <span className={task.status === 'completed' ? 'text-emerald-400' : task.status === 'failed' || task.status === 'cancelled' ? 'text-red-400' : 'text-amber-400'}>
                            {task.status}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{task.ownerAgent}</span>
                          <span aria-hidden="true">·</span>
                          <span>{task.priority}</span>
                          {task.dependsOn.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>depends on {task.dependsOn.length}</span>
                            </>
                          )}
                        </div>
                        <div className="text-sm font-semibold text-[#F1F5F9]">{task.title}</div>
                        <p className="text-xs text-[#94A3B8]">{task.description}</p>
                        {task.outputSummary && (
                          <p className="text-xs text-emerald-300/90 mt-1">{task.outputSummary}</p>
                        )}
                        {task.targetFiles.length > 0 && (
                          <div className="text-xs font-mono text-[#94A3B8]">
                            Files: {task.targetFiles.join(', ')}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {(task.status === 'queued' || task.status === 'paused') && (
                          <button
                            type="button"
                            disabled={task.status === 'queued' && !isReady}
                            onClick={() => void handleTaskAction(task.id, task.status === 'paused' ? 'resume' : 'run')}
                            className="min-h-[40px] px-3 text-xs font-medium bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-lg disabled:opacity-40 flex items-center gap-1.5"
                          >
                            <Play className="w-3.5 h-3.5" />
                            {task.status === 'paused' ? 'Resume' : isReady ? 'Run' : 'Blocked'}
                          </button>
                        )}
                        {task.status === 'queued' && (
                          <button
                            type="button"
                            onClick={() => void handleTaskAction(task.id, 'pause')}
                            aria-label={`Pause ${task.title}`}
                            className="min-h-[40px] px-3 text-xs bg-[#131823] border border-white/[0.08] rounded-lg text-[#F1F5F9] flex items-center gap-1"
                          >
                            <Pause className="w-3.5 h-3.5" /> Pause
                          </button>
                        )}
                        {task.status !== 'completed' && task.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => void handleTaskAction(task.id, 'cancel')}
                            aria-label={`Cancel ${task.title}`}
                            className="min-h-[40px] px-3 text-xs text-[#94A3B8] hover:text-red-400 border border-white/[0.08] rounded-lg"
                          >
                            Cancel
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleInspectSteps(task.id)}
                          className="min-h-[40px] px-3 text-xs text-[#94A3B8] hover:text-[#F1F5F9]"
                        >
                          {activeStepsTask === task.id ? 'Hide Steps' : 'Steps'}
                        </button>
                      </div>
                    </div>

                    {activeStepsTask === task.id && (
                      <div className="bg-[#090C11] border border-white/[0.06] rounded-lg p-3 space-y-2">
                        {steps.length === 0 ? (
                          <p className="text-xs text-[#94A3B8]">No recorded steps yet.</p>
                        ) : (
                          steps.map((s) => (
                            <div key={s.id} className="text-xs font-mono text-[#94A3B8]">
                              <span className="text-amber-400">#{s.stepIndex}</span> {s.label} — <span className="text-[#F1F5F9]">{s.output ?? s.status}</span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {section === 'team' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {agents.map((agent) => (
            <div key={agent.id} className="bg-[#0E121A] border border-white/[0.06] rounded-2xl p-4 space-y-2">
              <div className="text-xs font-mono text-[#94A3B8] flex items-center justify-between">
                <span>{agent.department}</span>
                <span className="tabular-nums">{agent.activeTaskCount ?? 0} active</span>
              </div>
              <div className="text-sm font-semibold text-[#F1F5F9]">{agent.name}</div>
              <div className="text-xs text-amber-400/90">{agent.role}</div>
              <p className="text-xs text-[#94A3B8] leading-relaxed">{agent.summary}</p>
            </div>
          ))}
        </div>
      )}

      {section === 'approvals' && (
        <div className="bg-[#0E121A] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.06]">
          {pendingApprovals.length === 0 ? (
            <div className="p-6 text-sm text-[#94A3B8]">No pending approval requests. Switch to ASSISTED mode or trigger a gated MCP tool to inspect approvals.</div>
          ) : (
            pendingApprovals.map((apr) => (
              <div key={apr.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-amber-400">{apr.actionType} · requested by {apr.requestedBy}</div>
                  <div className="text-sm font-semibold text-[#F1F5F9]">{apr.summary}</div>
                  <pre className="text-xs font-mono text-[#94A3B8] bg-[#090C11] border border-white/[0.06] rounded p-2 mt-1 overflow-x-auto max-w-xl">
                    {JSON.stringify(apr.details, null, 2)}
                  </pre>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleResolveApproval(apr.id, 'approved')}
                    className="min-h-[44px] px-4 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResolveApproval(apr.id, 'rejected')}
                    className="min-h-[44px] px-4 text-xs font-medium bg-[#131823] border border-white/[0.08] hover:border-red-500/60 text-red-300 rounded-lg flex items-center gap-1.5"
                  >
                    <XCircle className="w-4 h-4" /> Reject
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
