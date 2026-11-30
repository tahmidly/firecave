"use client";

import { isValidElement, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { CopyButton } from "./CopyButton";
import "./chat/chat.css";

function textOf(node: ReactNode): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

/** Readable names for common fence languages ("ts" -> "TypeScript"), as Orca's code block header shows them. */
const LANGS: Record<string, string> = {
  ts: "TypeScript", tsx: "TSX", typescript: "TypeScript", js: "JavaScript", jsx: "JSX", javascript: "JavaScript",
  py: "Python", python: "Python", sh: "Shell", bash: "Bash", zsh: "Shell", shell: "Shell", ps1: "PowerShell", powershell: "PowerShell",
  json: "JSON", yaml: "YAML", yml: "YAML", toml: "TOML", md: "Markdown", markdown: "Markdown", html: "HTML", css: "CSS",
  rs: "Rust", rust: "Rust", go: "Go", java: "Java", kt: "Kotlin", swift: "Swift", rb: "Ruby", php: "PHP", sql: "SQL",
  c: "C", cpp: "C++", cs: "C#", diff: "Diff", xml: "XML", dockerfile: "Dockerfile",
};

/** Markdown in Orca's chat style: 14px relaxed prose, bordered code blocks with a language header, framed tables. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="oc-md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          pre({ children }) {
            const lang = isValidElement<{ className?: string }>(children)
              ? /language-([\w-]+)/.exec(children.props.className ?? "")?.[1]
              : undefined;
            const code = textOf(children).replace(/\n$/, "");
            return (
              <div className="oc-code">
                {lang ? (
                  <div className="oc-code-head">
                    <span className="oc-code-lang" data-code-language={lang}>
                      {LANGS[lang.toLowerCase()] ?? lang}
                    </span>
                    <span className="oc-code-actions flex items-center gap-0.5">
                      <CopyButton text={code} />
                    </span>
                  </div>
                ) : (
                  <div className="oc-code-float">
                    <CopyButton text={code} />
                  </div>
                )}
                <pre>{children}</pre>
              </div>
            );
          },
          table({ children }) {
            return (
              <div className="oc-table">
                <table>{children}</table>
              </div>
            );
          },
          a({ href, children }) {
            return (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
