import React, { useEffect, useState } from 'react';
import { Environment, EnvironmentVariable } from '../../types/request';
import { LocalProject } from '../../types/workspace';
import { generateUUID } from '../../utils/uuid';
import { ENV_COLOR_PRESETS } from '../../constants/headers';
import { SaveEnvironment, DeleteEnvironment } from '../../../bindings/github.com/kodahq-cloud/api/app';
import { useWorkspaceAccess } from '../../contexts/WorkspaceAccess';

export interface EnvironmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  environments: Environment[];
  setEnvironments: React.Dispatch<React.SetStateAction<Environment[]>>;
  selectedEnvId: string | null;
  setSelectedEnvId: (id: string | null) => void;
  selectedProject?: LocalProject;
  onSuccessToast?: (msg: string) => void;
  onErrorToast?: (msg: string) => void;
}

export const EnvironmentModal: React.FC<EnvironmentModalProps> = ({
  isOpen,
  onClose,
  environments,
  setEnvironments,
  selectedEnvId,
  setSelectedEnvId,
  selectedProject,
  onSuccessToast,
  onErrorToast,
}) => {
  const [isSavingEnv, setIsSavingEnv] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ envId: string; x: number; y: number } | null>(null);
  const { readOnly } = useWorkspaceAccess();

  useEffect(() => {
    if (!contextMenu) return;
    const handleClose = () => setContextMenu(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('click', handleClose);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', handleClose);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu]);

  if (!isOpen) return null;

  const activeEnv = environments.find((e) => e.id === selectedEnvId) || environments[0] || null;

  const handleDuplicateEnvironment = (envId: string) => {
    const source = environments.find((e) => e.id === envId);
    if (!source) return;
    const newId = generateUUID();
    const duplicated: Environment = {
      ...source,
      id: newId,
      name: `${source.name} (Copy)`,
      variables: source.variables.map((v) => ({ ...v, id: generateUUID() })),
    };
    setEnvironments((prev) => {
      const idx = prev.findIndex((e) => e.id === envId);
      if (idx === -1) return [...prev, duplicated];
      const next = [...prev];
      next.splice(idx + 1, 0, duplicated);
      return next;
    });
    setSelectedEnvId(newId);
  };

  const handleDeleteEnvironment = async (envId: string) => {
    const remaining = environments.filter((e) => e.id !== envId);
    setEnvironments(remaining);
    if (selectedEnvId === envId || !remaining.some((e) => e.id === selectedEnvId)) {
      setSelectedEnvId(remaining[0]?.id ?? null);
    }
    if (selectedProject?.id) {
      try {
        await DeleteEnvironment(selectedProject.id, envId);
      } catch (err) {
        console.warn('Failed to delete environment on server:', err);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in">
      <div className="bg-surface border border-outline-variant rounded-2xl w-[80vw] max-w-[80vw] h-[80vh] max-h-[80vh] shadow-2xl overflow-hidden flex flex-col animate-scale-up">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between bg-surface-container-low">
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-primary text-[22px]">tune</span>
            <h3 className="font-headline-sm text-sm font-bold text-on-surface">Manage Environments & Variables</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {environments.length === 0 ? (
            <div className="p-5 overflow-y-auto flex-1">
            <div className="p-8 text-center border border-dashed border-outline-variant/60 rounded-2xl bg-surface-container-lowest space-y-3">
              <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto">
                <span className="material-symbols-outlined text-[26px]">dataset</span>
              </div>
              <div>
                <h4 className="text-sm font-bold text-on-surface">No Environments Yet</h4>
                <p className="text-xs text-on-surface-variant max-w-sm mx-auto mt-1">
                  Environments allow you to store secret keys, base URLs, and variables encrypted in the database.
                </p>
              </div>
              <button
                type="button"
                disabled={readOnly}
                onClick={() => {
                  const newId = generateUUID();
                  const newEnv: Environment = {
                    id: newId,
                    name: 'Production',
                    color: '#00d85e',
                    variables: [
                      { id: generateUUID(), key: 'base_url', value: 'https://api.example.com', enabled: true },
                    ],
                  };
                  setEnvironments([newEnv]);
                  setSelectedEnvId(newId);
                }}
                className="px-4 py-2 bg-primary hover:bg-primary/90 text-on-primary rounded-xl font-label-xs text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition-all"
              >
                <span className="material-symbols-outlined text-[16px]">add</span>
                <span>Create First Environment</span>
              </button>
            </div>
            </div>
          ) : (
            <div className="flex flex-1 min-h-0 overflow-hidden">
              {/* Left Vertical Environment List */}
              <aside className="w-48 shrink-0 border-r border-outline-variant bg-surface-container-low/60 p-3 flex flex-col gap-1.5 overflow-y-auto">
                {environments.map((env) => (
                  <button
                    key={env.id}
                    type="button"
                    onClick={() => setSelectedEnvId(env.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (readOnly) return;
                      setContextMenu({ envId: env.id, x: e.clientX, y: e.clientY });
                    }}
                    className={`w-full px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2.5 transition-all cursor-pointer text-left ${
                      selectedEnvId === env.id
                        ? 'bg-primary text-on-primary shadow-2xs'
                        : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: env.color }} />
                    <span className="truncate flex-1">{env.name}</span>
                  </button>
                ))}

                {/* Add Environment Button */}
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    const newId = generateUUID();
                    const newEnv: Environment = {
                      id: newId,
                      name: `Env ${environments.length + 1}`,
                      color: ENV_COLOR_PRESETS[environments.length % ENV_COLOR_PRESETS.length],
                      variables: [],
                    };
                    setEnvironments((prev) => [...prev, newEnv]);
                    setSelectedEnvId(newId);
                  }}
                  className="w-full mt-1 px-3 py-2 rounded-xl text-xs font-semibold text-primary hover:bg-primary/10 border border-dashed border-primary/40 flex items-center justify-center gap-1.5 transition-all cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <span className="material-symbols-outlined text-[15px]">add</span>
                  <span>Add Env</span>
                </button>
              </aside>

              {/* Right Environment Editor */}
              <fieldset disabled={readOnly} className="contents" data-testid="environment-editor-lock">
              <div className="flex-1 min-w-0 p-5 overflow-y-auto space-y-5">

              {/* Active Environment Settings (Name, Color, Delete) */}
              {activeEnv && (
                <div className="p-3.5 bg-surface-container-lowest border border-outline-variant/60 rounded-xl space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    {/* Name Input */}
                    <div className="flex-1 min-w-0">
                      <label className="block text-[10px] uppercase font-mono text-on-surface-variant mb-1">
                        Environment Name
                      </label>
                      <input
                        type="text"
                        value={activeEnv.name}
                        onChange={(e) => {
                          const newName = e.target.value;
                          setEnvironments((prev) =>
                            prev.map((env) => (env.id === activeEnv.id ? { ...env, name: newName } : env))
                          );
                        }}
                        placeholder="e.g. Production"
                        className="w-full bg-surface-container px-2.5 py-1.5 rounded-lg border border-outline-variant text-xs font-semibold text-on-surface outline-none focus:border-primary"
                      />
                    </div>

                    {/* Color Presets */}
                    <div className="shrink-0">
                      <label className="block text-[10px] uppercase font-mono text-on-surface-variant mb-1">
                        Color Theme
                      </label>
                      <div className="flex items-center gap-1.5 pt-0.5">
                        {ENV_COLOR_PRESETS.map((color) => (
                          <button
                            key={color}
                            type="button"
                            onClick={() => {
                              setEnvironments((prev) =>
                                prev.map((env) => (env.id === activeEnv.id ? { ...env, color } : env))
                              );
                            }}
                            className={`w-5 h-5 rounded-full transition-transform cursor-pointer ${
                              activeEnv.color === color ? 'scale-125 ring-2 ring-primary ring-offset-1' : 'hover:scale-110'
                            }`}
                            style={{ backgroundColor: color }}
                          />
                        ))}
                      </div>
                    </div>

                    {/* Delete Environment Button */}
                    {environments.length > 1 && (
                      <div className="shrink-0 pt-4">
                        <button
                          type="button"
                          onClick={() => handleDeleteEnvironment(activeEnv.id)}
                          title="Delete this environment"
                          className="p-1.5 text-on-surface-variant hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[18px]">delete</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Variables Table */}
              {activeEnv && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-on-surface">Variables ({activeEnv.name})</span>
                    <button
                      type="button"
                      onClick={() => {
                        const newV: EnvironmentVariable = {
                          id: generateUUID(),
                          key: '',
                          value: '',
                          enabled: true,
                        };
                        setEnvironments((prev) =>
                          prev.map((e) =>
                            e.id === activeEnv.id ? { ...e, variables: [...e.variables, newV] } : e
                          )
                        );
                      }}
                      className="text-primary hover:underline flex items-center gap-1 font-semibold cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[15px]">add</span> Add Variable
                    </button>
                  </div>

                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-outline-variant text-[10px] uppercase font-mono text-on-surface-variant">
                        <th className="w-8 py-2"></th>
                        <th className="py-2 w-1/2">Variable</th>
                        <th className="py-2 w-1/2">Value</th>
                        <th className="w-8 py-2"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeEnv.variables.map((v, index) => (
                        <tr key={v.id} className="border-b border-outline-variant/40 group hover:bg-surface-container/30">
                          <td className="py-1.5 px-1">
                            <input
                              type="checkbox"
                              checked={v.enabled}
                              onChange={(e) => {
                                const next = [...activeEnv.variables];
                                next[index].enabled = e.target.checked;
                                setEnvironments((prev) =>
                                  prev.map((env) =>
                                    env.id === activeEnv.id ? { ...env, variables: next } : env
                                  )
                                );
                              }}
                              className="rounded border-outline-variant text-primary focus:ring-primary w-3.5 h-3.5"
                            />
                          </td>
                          <td className="py-1.5 pr-2">
                            <input
                              type="text"
                              value={v.key}
                              placeholder="e.g. base_url"
                              onChange={(e) => {
                                const next = [...activeEnv.variables];
                                next[index].key = e.target.value;
                                setEnvironments((prev) =>
                                  prev.map((env) =>
                                    env.id === activeEnv.id ? { ...env, variables: next } : env
                                  )
                                );
                              }}
                              className="w-full bg-transparent px-2 py-1 rounded border border-outline-variant/60 font-mono text-xs text-on-surface outline-none focus:border-primary"
                            />
                          </td>
                          <td className="py-1.5 pr-2">
                            <input
                              type="text"
                              value={v.value}
                              placeholder="e.g. https://api.domain.com"
                              onChange={(e) => {
                                const next = [...activeEnv.variables];
                                next[index].value = e.target.value;
                                setEnvironments((prev) =>
                                  prev.map((env) =>
                                    env.id === activeEnv.id ? { ...env, variables: next } : env
                                  )
                                );
                              }}
                              className="w-full bg-transparent px-2 py-1 rounded border border-outline-variant/60 font-mono text-xs text-on-surface outline-none focus:border-primary"
                            />
                          </td>
                          <td className="py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                const next = activeEnv.variables.filter((_, i) => i !== index);
                                setEnvironments((prev) =>
                                  prev.map((env) =>
                                    env.id === activeEnv.id ? { ...env, variables: next } : env
                                  )
                                );
                              }}
                              className="text-on-surface-variant hover:text-rose-400 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[15px]">close</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              </div>
              </fieldset>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3 border-t border-outline-variant flex items-center justify-end gap-2 bg-surface-container-low">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-xl font-label-xs text-xs transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSavingEnv}
            onClick={async () => {
              if (readOnly) {
                onClose();
                return;
              }
              setIsSavingEnv(true);
              try {
                if (selectedProject?.id) {
                  for (const env of environments) {
                    await SaveEnvironment(selectedProject.id, {
                      id: env.id,
                      project_id: selectedProject.id,
                      name: env.name,
                      color: env.color,
                      values: env.variables.map((v) => ({
                        id: v.id,
                        env_id: env.id,
                        name: v.key,
                        value: v.value,
                      })),
                    } as any);
                  }
                }
                if (onSuccessToast) onSuccessToast('Environment settings saved.');
                onClose();
              } catch (err) {
                if (onErrorToast) onErrorToast('Failed to save environment settings');
              } finally {
                setIsSavingEnv(false);
              }
            }}
            className="px-4 py-1.5 bg-primary hover:bg-primary/90 text-on-primary rounded-xl font-label-xs text-xs font-semibold transition-all shadow-2xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
          >
            <span>{isSavingEnv ? 'Saving...' : 'Done'}</span>
            <span className="material-symbols-outlined text-[15px]">check</span>
          </button>
        </div>
      </div>

      {/* Environment Item Context Menu */}
      {contextMenu && (
        <div
          style={{
            position: 'fixed',
            left: `${contextMenu.x}px`,
            top: `${contextMenu.y}px`,
            zIndex: 9999,
          }}
          className="bg-surface border border-outline-variant rounded-xl shadow-xl py-1 w-44 text-xs animate-scale-up"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              handleDuplicateEnvironment(contextMenu.envId);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[15px] text-on-surface-variant">content_copy</span>
            <span>Duplicate</span>
          </button>
          <button
            type="button"
            onClick={() => {
              handleDeleteEnvironment(contextMenu.envId);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left text-error hover:bg-error/10 flex items-center gap-2 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[15px] text-error">delete</span>
            <span>Delete</span>
          </button>
        </div>
      )}
    </div>
  );
};
