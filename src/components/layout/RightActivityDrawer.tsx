import React, { useEffect, useRef, useState } from 'react';
import { Terminal, Trash2 } from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import type { TerminalLog } from '../../types/os';

const LEVEL_STYLES: Record<TerminalLog['level'], string> = {
  info: 'text-[#00F0FF]',
  success: 'text-[#00FF88]',
  warn: 'text-[#FFB800]',
  error: 'text-[#FF2A5F]',
  agent: 'text-[#C084FC]',
};

const AGENT_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  idle: { label: 'Standby', color: 'text-[#94A3B8]' },
  working: { label: 'Active', color: 'text-[#00F0FF]' },
  done: { label: 'Complete', color: 'text-[#00FF88]' },
  halted: { label: 'Halted', color: 'text-[#FF2A5F]' },
};

export const RightActivityDrawer: React.FC = () => {
  const { rightDrawerOpen, logs, clearLogs, subAgents } = useOSStore();
  const [filter, setFilter] = useState<'all' | 'agent' | 'error'>('all');
  const endRef = useRef<HTMLDivElement>(null);

  const visibleLogs =
    filter === 'all' ? logs : logs.filter((l) => l.level === filter);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [visibleLogs.length]);

  if (!rightDrawerOpen) return null;

  return (
    <aside className="hidden xl:flex flex-col w-[300px] shrink-0 cyber-panel border-y-0 border-r-0 overflow-hidden">
      {/* Sub-Agents Live Status */}
      <div className="p-3.5 border-b border-white/[0.08]">
        <div className="flex items-center justify-between mb-2.5">
          <h2 className="text-xs font-semibold text-[#F8FAFC] tracking-wide">Active Sub-Agents</h2>
          <span className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
            {subAgents.filter((a) => a.status === 'working').length} running
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2">
          {subAgents.map((agent) => {
            const meta = AGENT_STATUS_LABELS[agent.status] ?? AGENT_STATUS_LABELS.idle;
            return (
              <div
                key={agent.role}
                className={`px-3 py-2 rounded-lg bg-[#05050A]/75 border transition-colors ${
                  agent.status === 'working'
                    ? 'border-[#00F0FF]/45'
                    : agent.status === 'halted'
                      ? 'border-[#FF2A5F]/45'
                      : 'border-white/[0.07]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F8FAFC]">{agent.name}</span>
                  <span className={`text-[11px] font-mono ${meta.color}`}>{meta.label}</span>
                </div>
                <p className="text-[11px] text-[#94A3B8] truncate mt-0.5">{agent.task}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Execution Terminal */}
      <div className="flex-1 flex flex-col min-h-0">
        <div className="px-3.5 py-2.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
            <Terminal className="w-3.5 h-3.5 text-[#00F0FF]" />
            <span>Execution Log</span>
          </div>

          <div className="flex items-center gap-1">
            {(['all', 'agent', 'error'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium capitalize cursor-pointer transition-colors ${
                  filter === tab
                    ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                {tab}
              </button>
            ))}
            <button
              type="button"
              onClick={clearLogs}
              title="Clear terminal logs"
              className="p-1 text-[#94A3B8] hover:text-[#FF2A5F] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 font-mono text-[11px] leading-relaxed space-y-2 bg-[#05050A]/65">
          {visibleLogs.length === 0 ? (
            <div className="text-[#64748B] text-center py-8">No execution logs yet.</div>
          ) : (
            visibleLogs.map((log) => (
              <div key={log.id} className="break-words">
                <span className="text-[#64748B] tabular-nums">[{log.timestamp}]</span>{' '}
                <span className={`font-semibold ${LEVEL_STYLES[log.level]}`}>{log.source}</span>{' '}
                <span className="text-[#CBD5E1]">{log.message}</span>
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>
      </div>
    </aside>
  );
};
