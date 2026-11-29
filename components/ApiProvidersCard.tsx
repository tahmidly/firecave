"use client";

import { useEffect, useState } from "react";
import type { ApiProvider } from "@/shared/types";
import { getApi } from "@/lib/transport";
import { uid } from "@/lib/utils";
import { Icon } from "@/components/Icon";
import { AgentIcon } from "@/components/settings/agent-icons";
import { Btn, Field, IconBtn, List, Section, Select, SHEET, Tag } from "@/components/settings-ui";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const KINDS: { id: ApiProvider["kind"]; label: string; url: string; example: string; icon: string }[] = [
  { id: "openai", label: "OpenAI-compatible", url: "https://api.openai.com/v1", example: "gpt-4.1, gpt-4.1-mini", icon: "openai" },
  { id: "anthropic", label: "Anthropic", url: "https://api.anthropic.com", example: "claude-sonnet-5-5", icon: "claude" },
  { id: "gemini", label: "Google Gemini", url: "https://generativelanguage.googleapis.com", example: "gemini-2.5-pro, gemini-2.5-flash", icon: "gemini" },
];

const clean = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e));

const rowCls = "flex min-h-11 items-center gap-2.5 border-b-[0.5px] border-border py-2 last:border-b-0";

/**
 * Settings → Agents: the "Custom" group — providers reached with your own API key (chat only).
 * Rendered inside the agents list, same row style; filtered by the agents search box.
 */
export function ApiProvidersCard({ onChanged, query = "" }: { onChanged?: () => void; query?: string }) {
  const api = getApi();
  const [list, setList] = useState<ApiProvider[]>([]);
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<ApiProvider["kind"]>("openai");
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [key, setKey] = useState("");
  const [models, setModels] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api?.apiProvidersList?.().then(setList).catch(() => {});
  }, [api]);

  if (!api?.apiProvidersList) return null;

  const k = KINDS.find((x) => x.id === kind)!;
  const q = query.trim().toLowerCase();
  const kindOf = (p: ApiProvider) => KINDS.find((x) => x.id === p.kind)!;
  const shown = list.filter((p) => !q || [p.name, kindOf(p).label, ...p.models].some((s) => s.toLowerCase().includes(q)));

  // While searching, hide the whole group when nothing in it matches (unless the add form is open).
  if (q && shown.length === 0 && !adding) return null;

  function reset() {
    setAdding(false);
    setName("");
    setBaseUrl("");
    setKey("");
    setModels("");
    setError(null);
  }

  async function save() {
    setError(null);
    setBusy(true);
    try {
      const next = await api!.apiProvidersSave!({
        id: uid(),
        name: name.trim() || k.label,
        kind,
        baseUrl: baseUrl.trim() || k.url,
        models: models.split(/[,\n]/).map((m) => m.trim()).filter(Boolean),
        apiKey: key,
      });
      setList(next);
      reset();
      onChanged?.();
    } catch (e) {
      setError(clean(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setList(await api!.apiProvidersDelete!(id));
    onChanged?.();
  }

  return (
    <Section
      title={`Custom (${list.length})`}
      searchId="api-providers"
      action={
        !adding && (
          <Btn variant="ghost" size="small" onClick={() => setAdding(true)}>
            <Icon name="plus" size={14} /> Add custom provider
          </Btn>
        )
      }
    >
      <List variant="catalog">
        {list.length === 0 && !adding && (
          <button type="button" onClick={() => setAdding(true)} className="group/row flex min-h-11 w-full items-center gap-2.5 py-2 text-left outline-none">
            <span className="flex size-4 shrink-0 items-center justify-center text-faint">
              <Icon name="plus" size={14} />
            </span>
            <span className="text-[13px] text-muted-foreground group-hover/row:text-foreground">Add an OpenAI-compatible, Anthropic or Google Gemini endpoint with your own key</span>
          </button>
        )}

        {shown.map((p) => (
          <div key={p.id} className={rowCls} title={p.baseUrl}>
            <AgentIcon id={kindOf(p).icon} name={p.name} />
            <span className="min-w-0 truncate text-[13px] font-medium text-foreground">{p.name}</span>
            <Tag className="max-[420px]:hidden">{kindOf(p).label}</Tag>
            <span className="min-w-0 truncate text-[12px] text-faint max-[420px]:hidden">{p.models.join(", ")}</span>
            <span className="ml-auto flex shrink-0 items-center gap-3">
              <span className={`text-[12px] ${p.hasKey ? "text-muted-foreground" : "text-warning"}`}>{p.hasKey ? "Key saved" : "No key"}</span>
              <IconBtn label={`Remove ${p.name}`} onClick={() => void remove(p.id)} className="size-6 hover:text-destructive">
                <Icon name="trash" size={14} />
              </IconBtn>
            </span>
          </div>
        ))}

      </List>

      <Dialog open={adding} onOpenChange={(o) => !o && reset()}>
        <DialogContent className={cn("sm:max-w-[480px]", SHEET)}>
          <form
            autoComplete="off"
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (models.trim() && !busy) void save();
            }}
          >
            <DialogHeader className="flex-row items-center gap-3 pr-8">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-layer-2 shadow-[inset_0_0_0_0.5px_var(--border)]">
                <AgentIcon id={k.icon} name={k.label} className="size-5" />
              </span>
              <div className="flex min-w-0 flex-col">
                <DialogTitle>Add custom provider</DialogTitle>
                <DialogDescription className="truncate">Chat with any model using your own API key</DialogDescription>
              </div>
            </DialogHeader>

            <div className="grid gap-3">
              <div className="grid gap-1.5">
                <span className="text-[13px] font-medium leading-5 text-foreground">Type</span>
                <Select
                  size="form"
                  label="Provider type"
                  value={kind}
                  options={KINDS.map((x) => ({ id: x.id, label: x.label, icon: <AgentIcon id={x.icon} name={x.label} /> }))}
                  onChange={(v) => setKind(v as ApiProvider["kind"])}
                />
              </div>
              <Labeled label="Name" optional>
                <Field size="form" autoFocus value={name} onChange={(e) => setName(e.target.value)} className="w-full" />
              </Labeled>
              <Labeled label="Base URL" optional>
                <Field size="form" spellCheck={false} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className="w-full font-mono" />
              </Labeled>
              <Labeled label="API key">
                <Field size="form" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className="w-full font-mono" />
              </Labeled>
              <Labeled label="Models" hint="Comma separated">
                <Field size="form" spellCheck={false} value={models} onChange={(e) => setModels(e.target.value)} className="w-full font-mono" />
              </Labeled>
            </div>

            <p className="flex gap-2 text-[12px] leading-4 text-muted-foreground">
              <Icon name="lock" size={14} className="shrink-0 text-faint" />
              The key is encrypted on this computer, never shown again and never synced. Custom providers are chat only: no files or commands.
            </p>
            {error && <p className="text-[13px] leading-5 text-destructive">{error}</p>}
            <DialogFooter>
              <Btn variant="ghost" onClick={reset}>
                Cancel
              </Btn>
              <Btn type="submit" variant="primary" disabled={!models.trim() || busy}>
                {busy ? "Adding…" : "Add provider"}
              </Btn>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

function Labeled({ label, optional, hint, children }: { label: string; optional?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-[13px] font-medium leading-5 text-foreground">
        {label}
        {optional && <span className="font-normal text-faint"> (optional)</span>}
        {hint && <span className="font-normal text-faint"> ({hint.toLowerCase()})</span>}
      </span>
      {children}
    </label>
  );
}
