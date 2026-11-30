"use client";

import { useState } from "react";
import { RotateCw, SquareTerminal } from "lucide-react";
import { TerminalView } from "@/components/TerminalView";
import { AgentIcon } from "@/components/settings/agent-icons";
import { IconButton } from "@/components/shell/IconButton";
import { Hint } from "@/components/shell/Hint";

function folderName(cwd: string | null): string {
  if (!cwd) return "Home folder";
  return cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd;
}

/**
 * A session run by a terminal agent (Codex, OpenCode, Cursor CLI, …): the agent's own interface in a full-pane
 * terminal, started in the project folder. Restart starts a fresh shell + agent.
 */
export function AgentTerminalSession({ agent, agentName, cwd, onExit }: { agent: string; agentName: string; cwd: string | null; onExit?: (code: number | null) => void }) {
  const [run, setRun] = useState(0);
  const [exited, setExited] = useState(false);
  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border-muted px-3 text-[13px]">
        <span className="flex size-4 shrink-0 items-center justify-center">
          <AgentIcon id={agent} name={agentName} />
        </span>
        <span className="shrink-0 font-medium text-foreground">{agentName}</span>
        <span className="text-faint" aria-hidden>
          /
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-muted-foreground" title={cwd ?? undefined}>
          {folderName(cwd)}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-[12px] text-faint">
          <SquareTerminal className="size-3.5" />
          {exited ? "Exited" : "Terminal"}
        </span>
        <Hint label={`Restart ${agentName}`}>
          <IconButton
            aria-label={`Restart ${agentName}`}
            onClick={() => {
              setExited(false);
              setRun((n) => n + 1);
            }}
          >
            <RotateCw className="size-3.5" />
          </IconButton>
        </Hint>
      </div>
      <div className="min-h-0 flex-1">
        <TerminalView
          key={run}
          bare
          cwd={cwd}
          agent={agent}
          agentName={agentName}
          onExit={(code) => {
            setExited(true);
            onExit?.(code);
          }}
        />
      </div>
    </div>
  );
}
