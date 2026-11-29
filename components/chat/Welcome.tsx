"use client";

import { Icon, type IconName } from "@/components/Icon";
import "./chat.css";

const CHAT_SUGGESTIONS: { icon: IconName; title: string; prompt: string }[] = [
  { icon: "outline-brain", title: "Brainstorm ideas", prompt: "Help me brainstorm ideas for a side project I can build in a weekend." },
  { icon: "pencil-line", title: "Draft a message", prompt: "Help me write a clear, friendly email asking a colleague for a status update." },
  { icon: "help", title: "Explain a concept", prompt: "Explain how HTTP caching works, with a simple analogy." },
  { icon: "outline-text", title: "Translate or polish", prompt: "Polish this text so it reads naturally and concisely: " },
];

const CODE_SUGGESTIONS: { icon: IconName; title: string; prompt: string }[] = [
  { icon: "filetree", title: "Explain this codebase", prompt: "Give me a high-level tour of this project: structure, entry points and key modules." },
  { icon: "circle-exclamation", title: "Find and fix a bug", prompt: "Look for likely bugs or error-prone code in this project and propose fixes." },
  { icon: "flask", title: "Write tests", prompt: "Suggest and write tests for the least-covered important code in this project." },
  { icon: "review", title: "Review recent changes", prompt: "Review the most recent changes in this project and point out any problems." },
];

/** opencode-style empty session: a quiet heading, the working location, and a short list of starter prompts. */
export function Welcome({ mode, cwd, onPick }: { mode: "chat" | "code"; cwd: string | null; onPick: (prompt: string) => void }) {
  const suggestions = mode === "chat" ? CHAT_SUGGESTIONS : CODE_SUGGESTIONS;
  const project = cwd ? (cwd.split(/[\\/]/).pop() ?? cwd) : null;
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[744px] flex-col justify-center px-4 py-10 max-md:py-6">
      <h1 className="text-[15px] font-[530] leading-6 tracking-[-0.04px] text-foreground max-md:text-[17px]">{mode === "chat" ? "New chat" : "New session"}</h1>
      <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[13px] leading-5 text-muted-foreground max-md:text-[14px]">
        {mode === "chat" ? (
          <span>A plain conversation: no file or command access. Switch to Code to work on a project.</span>
        ) : project ? (
          <>
            <Icon name="folder" className="shrink-0 text-faint" />
            <span className="shrink-0 text-foreground max-md:min-w-0 max-md:shrink max-md:truncate">{project}</span>
            <span className="oc-slash" aria-hidden="true" />
            <span className="min-w-0 truncate font-mono text-[12px] text-faint max-md:hidden">{cwd}</span>
          </>
        ) : (
          <span>Pick a project folder below, or just start chatting.</span>
        )}
      </div>
      <div className="mt-6 flex flex-col max-md:-mx-2">
        {suggestions.map((s) => (
          <button
            key={s.title}
            type="button"
            onClick={() => onPick(s.prompt)}
            className="group flex h-9 min-w-0 items-center gap-2 rounded-[6px] px-2 text-left text-[13px] leading-5 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:gap-3 max-md:rounded-[8px] max-md:text-[15px] max-md:active:bg-accent"
          >
            <Icon name={s.icon} className="shrink-0 text-faint group-hover:text-foreground" />
            <span className="shrink-0 font-[530] text-foreground max-md:min-w-0 max-md:shrink max-md:truncate">{s.title}</span>
            <span className="min-w-0 truncate text-faint max-md:hidden">{s.prompt}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
