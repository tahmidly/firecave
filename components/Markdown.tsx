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

/** Markdown in opencode's transcript style: 14px/160% prose, flat inset code blocks with hover actions, framed tables. */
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
            return (
              <div className="oc-code">
                <pre>{children}</pre>
                <div className="oc-code-toolbar">
                  {lang && <span className="oc-code-lang">{lang}</span>}
                  <CopyButton text={textOf(children).replace(/\n$/, "")} />
                </div>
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
