"use client";
import {useState} from "react";
import { SelectMenu } from "@/components/ui/select-menu";
import {FRESHNESS_THRESHOLDS, type FreshnessThreshold} from "@/modules/personal/application/knowledge-freshness";
import type {SourceListItemModel} from "@/server/source-read";
import { Label } from "@/components/ui/label";

export type FreshnessPreference = {thresholdDays:FreshnessThreshold;version:number};

/** When a folder counts as due for an update. Beside the list it decides (2026-12-26-one-attention-rule-design.md §5). */
export function FreshnessSettings({workspaceId,items,preference,onChange,settling=false}: {workspaceId:string;items:SourceListItemModel[];preference:FreshnessPreference;onChange:(preference:FreshnessPreference)=>void;/** Saved, and the pages that count with it are still being fetched. */settling?:boolean}) {
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  async function save(thresholdDays:FreshnessThreshold) {
    setSaving(true);setError("");
    try {
      const response=await fetch(`/api/workspaces/${workspaceId}/personal/freshness`,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({value:{thresholdDays},version:preference.version})});
      const body=await response.json();
      if (!response.ok) throw new Error(body.error?.message??body.message??"Could not save. Reload and try again.");
      onChange({thresholdDays,version:body.version});
    } catch (error) {setError(error instanceof Error?error.message:"Could not save. Reload and try again.");}
    finally {setSaving(false);}
  }
  if (!items.some(item => item.source.sourceType === "FOLDER_SYNC" && item.source.status === "ACTIVE")) return null;
  return <section aria-label="Knowledge freshness" className="space-y-2">
    <details>
      <summary className="kh-focus-ring w-fit cursor-pointer rounded-md text-caption text-kh-text-muted">Freshness reminder settings</summary>
      <div className="mt-2 space-y-2">
        <Label inline className="flex-wrap">Review folders after<SelectMenu aria-label="Freshness threshold" value={preference.thresholdDays} disabled={saving||settling} onValueChange={days=>void save(days)} options={FRESHNESS_THRESHOLDS.map(days=>({value:days,label:days === 7 ? "1 week" : days === 14 ? "2 weeks" : "1 month"}))} /></Label>
        <p className="text-caption text-kh-text-muted">Age reflects the last applied import. External folders are not checked automatically.</p>
      </div>
    </details>
    {error?<p role="alert" className="text-body-sm text-kh-text">{error}</p>:null}
    {saving||settling?<p role="status" className="text-caption text-kh-text-muted">Saving reminder preference…</p>:null}
  </section>;
}
