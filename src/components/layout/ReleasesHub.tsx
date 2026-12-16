import React from 'react';
import { ExternalLink, GitBranch } from 'lucide-react';
import { UpdateManager } from './UpdateManager';

export const ReleasesHub: React.FC = () => {
  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      <header className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-[#F8FAFC]">Downloads &amp; Release Center</h1>
          <p className="text-xs text-[#94A3B8]">
            Official FURQUAN AI GitHub Releases, Android APK builds, version updates, and release notes.
          </p>
        </div>

        <a
          href="https://github.com/furqanrahi97-eng/furquan-ai-apk"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-white/[0.08] hover:border-[#0088FF] text-xs font-medium text-[#F8FAFC] whitespace-nowrap"
        >
          <GitBranch className="w-3.5 h-3.5 text-[#0088FF]" />
          <span>furqanrahi97-eng/furquan-ai-apk</span>
          <ExternalLink className="w-3 h-3 text-[#94A3B8]" />
        </a>
      </header>

      <div className="flex-1 overflow-y-auto p-5 pb-20 md:pb-6">
        <div className="max-w-3xl">
          <UpdateManager />
        </div>
      </div>
    </div>
  );
};
