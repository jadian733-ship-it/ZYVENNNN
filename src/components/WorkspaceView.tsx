import { useEffect, useState } from 'react';
import {
  FileCode2,
  Folder,
  FolderPlus,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import type { DiffLine, ProjectRecord, SceneNodeInfo, SearchMatch, WorkspaceNode } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

interface Props {
  project: ProjectRecord;
  onRefreshOverview: () => void;
}

function flattenTree(nodes: WorkspaceNode[], depth = 0): Array<{ node: WorkspaceNode; depth: number }> {
  const out: Array<{ node: WorkspaceNode; depth: number }> = [];
  for (const n of nodes) {
    out.push({ node: n, depth });
    if (n.type === 'directory' && n.children) {
      out.push(...flattenTree(n.children, depth + 1));
    }
  }
  return out;
}

export function WorkspaceView({ project, onRefreshOverview }: Props) {
  const [tree, setTree] = useState<WorkspaceNode[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('');
  const [originalContent, setOriginalContent] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [subTab, setSubTab] = useState<'editor' | 'diff' | 'scene' | 'preview'>('editor');
  const [diffLines, setDiffLines] = useState<DiffLine[]>([]);
  const [sceneFile, setSceneFile] = useState<string | null>(null);
  const [sceneNodes, setSceneNodes] = useState<SceneNodeInfo[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string>('');
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchMatch[] | null>(null);
  const [newPath, setNewPath] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadTreeAndScene = async () => {
    try {
      const [t, s] = await Promise.all([api.getWorkspaceTree(project.id), api.getScene(project.id)]);
      setTree(t.tree);
      setSceneFile(s.sceneFile);
      setSceneNodes(s.nodes);
      if (!selectedPath) {
        const firstFile = flattenTree(t.tree).find((item) => item.node.type === 'file');
        if (firstFile) await openFile(firstFile.node.path);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load workspace.');
    }
  };

  useEffect(() => {
    setSelectedPath('');
    setOriginalContent('');
    setDraftContent('');
    setSearchResults(null);
    setPreviewHtml('');
    setPreviewError(null);
    void loadTreeAndScene();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  const openFile = async (relPath: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await api.readFile(project.id, relPath);
      setSelectedPath(res.path);
      setOriginalContent(res.content);
      setDraftContent(res.content);
      setDiffLines([]);
      setSubTab('editor');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not read file.');
    }
  };

  const handleSave = async () => {
    if (!selectedPath) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await api.saveFile(project.id, selectedPath, draftContent, 'Manual workspace save');
      setOriginalContent(draftContent);
      setDiffLines(res.diff);
      setStatusMessage(
        `Saved ${res.path} (${res.size} B)${res.checkpointId ? ` · checkpoint ${res.checkpointId}` : ''}`
      );
      await loadTreeAndScene();
      onRefreshOverview();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleShowDiff = async () => {
    if (!selectedPath) return;
    setSubTab('diff');
    try {
      const res = await api.previewDiff(project.id, selectedPath, draftContent);
      setDiffLines(res.diff);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not compute diff.');
    }
  };

  const handleCreateFile = async () => {
    const clean = newPath.trim();
    if (!clean) return;
    setErrorMessage(null);
    try {
      await api.saveFile(project.id, clean, clean.endsWith('.json') ? '{\n  \n}\n' : '// New file\n', 'Create new file');
      setNewPath('');
      await loadTreeAndScene();
      await openFile(clean);
      onRefreshOverview();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not create file.');
    }
  };

  const handleCreateFolder = async () => {
    const clean = newPath.trim();
    if (!clean) return;
    setErrorMessage(null);
    try {
      await api.createFolder(project.id, clean);
      setNewPath('');
      await loadTreeAndScene();
      setStatusMessage(`Created folder ${clean}`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not create folder.');
    }
  };

  const handleDelete = async () => {
    if (!selectedPath) return;
    const confirmed = window.confirm(`Delete "${selectedPath}"? A rollback checkpoint will be created first.`);
    if (!confirmed) return;
    setErrorMessage(null);
    try {
      const res = await api.deleteFile(project.id, selectedPath);
      setStatusMessage(`Deleted ${res.deleted} (rollback checkpoint: ${res.checkpointId})`);
      setSelectedPath('');
      setDraftContent('');
      setOriginalContent('');
      await loadTreeAndScene();
      onRefreshOverview();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    try {
      const res = await api.searchWorkspace(project.id, searchQuery);
      setSearchResults(res.matches);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Search failed.');
    }
  };

  const handleLoadPreview = async () => {
    setSubTab('preview');
    setPreviewError(null);
    try {
      const res = await api.getPreview(project.id);
      setPreviewHtml(res.html);
    } catch (err) {
      setPreviewHtml('');
      setPreviewError(err instanceof Error ? err.message : 'Preview unavailable.');
    }
  };

  const flatNodes = flattenTree(tree);
  const isDirty = draftContent !== originalContent;
  const inspectedNode = sceneNodes.find((n) => n.id === selectedNodeId) ?? sceneNodes[0] ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#F1F5F9]">Workspace</h1>
          <p className="text-xs text-[#94A3B8] font-mono mt-0.5">
            workspace/{project.id}/ · {project.engine}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0E121A] border border-white/[0.06] rounded-lg">
          {([
            ['editor', 'Code'],
            ['diff', 'Diff'],
            ['scene', 'Scene'],
            ['preview', 'Live Preview'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => (key === 'diff' ? void handleShowDiff() : key === 'preview' ? void handleLoadPreview() : setSubTab(key))}
              className={`min-h-[36px] px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === key ? 'bg-amber-500 text-[#090C11]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {statusMessage && <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">{statusMessage}</p>}
      {errorMessage && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{errorMessage}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* File Explorer Column */}
        <aside className="lg:col-span-4 xl:col-span-3 bg-[#0E121A] border border-white/[0.06] rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#F1F5F9]">Files</span>
            <button
              type="button"
              onClick={() => void loadTreeAndScene()}
              aria-label="Refresh file tree"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center text-[#94A3B8] hover:text-[#F1F5F9] rounded-lg"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSearch} className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search workspace"
                aria-label="Search workspace files"
                className="w-full min-h-[40px] pl-8 pr-2 text-xs bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9] placeholder:text-[#5B6678]"
              />
            </div>
            <button
              type="submit"
              className="min-h-[40px] px-3 text-xs bg-[#131823] border border-white/[0.08] rounded-lg text-[#F1F5F9] hover:bg-[#1A2130]"
            >
              Find
            </button>
          </form>

          {searchResults ? (
            <div className="space-y-1.5 max-h-[340px] overflow-y-auto">
              <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                <span>{searchResults.length} match(es)</span>
                <button type="button" onClick={() => setSearchResults(null)} className="text-amber-400">Clear</button>
              </div>
              {searchResults.map((m, idx) => (
                <button
                  key={`${m.path}:${m.line}:${idx}`}
                  type="button"
                  onClick={() => void openFile(m.path)}
                  className="w-full text-left p-2 rounded-lg bg-[#090C11] hover:bg-[#131823] border border-white/[0.06]"
                >
                  <div className="text-xs font-mono text-amber-400 truncate">{m.path}:{m.line}</div>
                  <div className="text-[11px] font-mono text-[#94A3B8] truncate mt-0.5">{m.preview}</div>
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-0.5 max-h-[360px] overflow-y-auto">
              {flatNodes.map(({ node, depth }) =>
                node.type === 'directory' ? (
                  <div
                    key={node.path}
                    style={{ paddingLeft: `${depth * 12 + 6}px` }}
                    className="flex items-center gap-2 py-1.5 text-xs text-[#94A3B8]"
                  >
                    <Folder className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate font-mono">{node.name}</span>
                  </div>
                ) : (
                  <button
                    key={node.path}
                    type="button"
                    onClick={() => void openFile(node.path)}
                    style={{ paddingLeft: `${depth * 12 + 6}px` }}
                    className={`w-full min-h-[36px] flex items-center gap-2 pr-2 rounded-lg text-xs transition-colors ${
                      selectedPath === node.path
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'text-[#F1F5F9] hover:bg-[#131823]'
                    }`}
                  >
                    <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                    <span className="truncate font-mono">{node.name}</span>
                  </button>
                )
              )}
            </div>
          )}

          {/* Create file or folder */}
          <div className="pt-3 border-t border-white/[0.06] space-y-2">
            <input
              type="text"
              value={newPath}
              onChange={(e) => setNewPath(e.target.value)}
              placeholder="src/systems/timer.js"
              aria-label="New file or folder relative path"
              className="w-full min-h-[40px] px-2.5 text-xs font-mono bg-[#090C11] border border-white/[0.08] rounded-lg text-[#F1F5F9] placeholder:text-[#5B6678]"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleCreateFile()}
                className="min-h-[40px] px-2 text-xs font-medium bg-[#131823] hover:bg-[#1A2130] border border-white/[0.08] rounded-lg text-[#F1F5F9] flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> File
              </button>
              <button
                type="button"
                onClick={() => void handleCreateFolder()}
                className="min-h-[40px] px-2 text-xs font-medium bg-[#131823] hover:bg-[#1A2130] border border-white/[0.08] rounded-lg text-[#F1F5F9] flex items-center justify-center gap-1.5"
              >
                <FolderPlus className="w-3.5 h-3.5" /> Folder
              </button>
            </div>
          </div>
        </aside>

        {/* Main Editor / Diff / Scene / Preview Column */}
        <div className="lg:col-span-8 xl:col-span-9 bg-[#0E121A] border border-white/[0.06] rounded-2xl overflow-hidden flex flex-col min-h-[480px]">
          {subTab === 'editor' && (
            <>
              <div className="px-4 py-3 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-mono text-[#F1F5F9] truncate">
                  {selectedPath || 'Select a file from explorer'}
                  {isDirty && <span className="text-amber-400 ml-2">· modified</span>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={!selectedPath || busy}
                    onClick={() => void handleSave()}
                    className="min-h-[40px] px-3.5 text-xs font-medium bg-amber-500 hover:bg-amber-400 text-[#090C11] rounded-lg disabled:opacity-40 flex items-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" /> Save
                  </button>
                  <button
                    type="button"
                    disabled={!selectedPath}
                    onClick={() => void handleDelete()}
                    aria-label="Delete current file"
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#94A3B8] hover:text-red-400 border border-white/[0.08] rounded-lg disabled:opacity-40"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <textarea
                value={draftContent}
                onChange={(e) => setDraftContent(e.target.value)}
                disabled={!selectedPath}
                aria-label="File code editor"
                spellCheck={false}
                className="code-input flex-1 w-full min-h-[420px] p-4 bg-[#090C11] text-[#F1F5F9] text-xs leading-6 resize-none focus:outline-none"
              />
            </>
          )}

          {subTab === 'diff' && (
            <div className="p-4 space-y-3 flex-1 overflow-auto">
              <div className="text-xs font-mono text-[#94A3B8]">
                Comparing working draft against saved disk file: <span className="text-[#F1F5F9]">{selectedPath}</span>
              </div>
              <div className="bg-[#090C11] border border-white/[0.06] rounded-lg overflow-x-auto">
                {diffLines.length === 0 ? (
                  <p className="p-4 text-xs text-[#94A3B8]">No changes detected between buffer and saved file.</p>
                ) : (
                  diffLines.map((line, i) => (
                    <div
                      key={i}
                      className={`px-3 py-0.5 text-xs font-mono whitespace-pre ${
                        line.type === 'add'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : line.type === 'remove'
                            ? 'bg-red-500/15 text-red-300'
                            : 'text-[#94A3B8]'
                      }`}
                    >
                      <span className="inline-block w-8 text-right pr-2 opacity-60 tabular-nums">
                        {line.oldLine ?? ''}
                      </span>
                      <span className="inline-block w-8 text-right pr-2 opacity-60 tabular-nums">
                        {line.newLine ?? ''}
                      </span>
                      <span className="inline-block w-4">{line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}</span>
                      {line.text}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {subTab === 'scene' && (
            <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4 flex-1">
              <div className="space-y-3">
                <div className="text-xs text-[#94A3B8]">
                  Parsed from <span className="font-mono text-[#F1F5F9]">{sceneFile ?? 'none'}</span>
                </div>
                <div className="space-y-1">
                  {sceneNodes.length === 0 ? (
                    <p className="text-xs text-[#94A3B8]">No scene nodes found in project.</p>
                  ) : (
                    sceneNodes.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => setSelectedNodeId(n.id)}
                        className={`w-full min-h-[40px] px-3 py-2 text-left rounded-lg text-xs flex items-center justify-between gap-2 ${
                          inspectedNode?.id === n.id
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-[#090C11] text-[#F1F5F9] hover:bg-[#131823]'
                        }`}
                      >
                        <span className="font-medium truncate">
                          {n.parent ? '  ' : ''}{n.name}
                        </span>
                        <span className="font-mono text-[#94A3B8] shrink-0">{n.type}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
              <div className="bg-[#090C11] border border-white/[0.06] rounded-lg p-4 space-y-3">
                <h3 className="text-xs font-semibold text-[#F1F5F9]">Inspector</h3>
                {inspectedNode ? (
                  <>
                    <div className="text-xs text-[#94A3B8]">
                      Node: <span className="text-[#F1F5F9] font-mono">{inspectedNode.name}</span> · Type:{' '}
                      <span className="text-[#F1F5F9] font-mono">{inspectedNode.type}</span>
                    </div>
                    <pre className="text-xs font-mono text-[#F1F5F9] overflow-auto max-h-[300px]">
                      {JSON.stringify(inspectedNode.properties, null, 2)}
                    </pre>
                  </>
                ) : (
                  <p className="text-xs text-[#94A3B8]">Select a node to inspect properties.</p>
                )}
              </div>
            </div>
          )}

          {subTab === 'preview' && (
            <div className="p-4 space-y-3 flex-1 flex flex-col">
              <div className="flex items-center justify-between gap-3">
                <div className="text-xs text-[#94A3B8]">
                  Sandboxed runtime preview ({project.engine}) — use WASD / Arrow keys + E to interact with relays.
                </div>
                <button
                  type="button"
                  onClick={() => void handleLoadPreview()}
                  className="min-h-[38px] px-3 text-xs font-medium bg-[#131823] border border-white/[0.08] rounded-lg text-[#F1F5F9] flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" /> Reload
                </button>
              </div>
              {previewError ? (
                <div className="flex-1 flex items-center justify-center bg-[#090C11] border border-white/[0.06] rounded-lg p-6 text-center">
                  <div className="max-w-md space-y-2">
                    <p className="text-sm font-medium text-amber-300">Runtime preview unavailable</p>
                    <p className="text-xs text-[#94A3B8]">{previewError}</p>
                  </div>
                </div>
              ) : (
                <iframe
                  title={`${project.name} Live Preview`}
                  sandbox="allow-scripts"
                  srcDoc={previewHtml}
                  className="w-full flex-1 min-h-[400px] bg-[#090C11] border border-white/[0.06] rounded-lg"
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
