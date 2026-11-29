"use client";

import { getApi } from "@/lib/transport";
import type { ClaudeStatus, Settings } from "@/shared/types";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RemoteSection } from "@/components/RemoteSection";
import { PERMISSION_MODES } from "@/components/chat/Composer";
import { Btn, List, Row, Section, Select } from "@/components/settings-ui";
import { cn } from "@/lib/utils";

interface Props {
  settings: Settings;
  status: ClaudeStatus | null;
  theme: "dark" | "light";
  onTheme: (t: "dark" | "light") => void;
  onChange: (key: string, value: string) => void;
  onClose: () => void;
}

/** Compact settings dialog (legacy; the full page is SettingsPage). Same opencode-style rows. */
export function SettingsModal({ settings, status, theme, onTheme, onChange, onClose }: Props) {
  const ok = !!(status?.installed && status.loggedIn);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-[15px] font-semibold">Settings</DialogTitle>
          <DialogDescription className="text-[13px]">Everything runs locally through your Claude Code installation.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-8">
          <Section title="Claude Code">
            <List>
              <Row
                title={
                  <span className="flex items-center gap-1.5">
                    <span className={cn("size-1.5 rounded-full", ok ? "bg-success" : "bg-destructive")} />
                    {status?.installed ? `Installed · ${status.version}` : "Not detected"}
                  </span>
                }
                description={
                  <>
                    {status?.loggedIn ? `Signed in via ${status.authMethod}${status.subscriptionType ? ` (${status.subscriptionType})` : ""}` : "Not signed in — run `claude auth login` in a terminal"}
                    {status?.path && <span className="block break-all font-mono text-[12px]">{status.path}</span>}
                  </>
                }
              />
            </List>
          </Section>

          <Section title="General">
            <List>
              <Row title="Color scheme">
                <Select
                  label="Color scheme"
                  value={theme}
                  options={[
                    { id: "light", label: "Light" },
                    { id: "dark", label: "Dark" },
                  ]}
                  onChange={(v) => onTheme(v as "dark" | "light")}
                />
              </Row>
              <Row title="Permission mode" description="When Claude is blocked, an Allow / Deny card appears in the chat.">
                <Select label="Permission mode" value={settings.permissionMode || "acceptEdits"} options={PERMISSION_MODES.map((m) => ({ id: m.id, label: m.label }))} onChange={(v) => onChange("permissionMode", v)} />
              </Row>
              <Row title="Default project folder" description={settings.defaultDir ? <span className="break-all font-mono text-[12px]">{settings.defaultDir}</span> : "None"}>
                {settings.defaultDir && (
                  <Btn variant="ghost-muted" onClick={() => onChange("defaultDir", "")}>
                    Clear
                  </Btn>
                )}
                <Btn
                  onClick={async () => {
                    const f = await getApi()?.selectFolder();
                    if (f) onChange("defaultDir", f);
                  }}
                >
                  Browse
                </Btn>
              </Row>
            </List>
          </Section>

          <RemoteSection />
        </div>
      </DialogContent>
    </Dialog>
  );
}
