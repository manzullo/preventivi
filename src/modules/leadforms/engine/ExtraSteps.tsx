"use client";

// Step avanzati: data con fasce (slot come il BookingWidget di Tabbble),
// valutazione a stelle, riepilogo con stima indicativa per servizio.

import type { KeyboardEvent } from "react";
import { cn } from "@/design/ui";
import type { Answers, PublicStep, StepConfig } from "../schema";

type OnChange = (v: string | string[] | number, autoAdvance?: boolean) => void;
/** Chi dà il nome e la descrizione al controllo, per i lettori di schermo. */
export type Etichette = { labelId?: string; describedBy?: string; invalid?: boolean };
type DateCfg = Extract<StepConfig, { type: "date" }>;
type RatingCfg = Extract<StepConfig, { type: "rating" }>;
type SummaryCfg = Extract<StepConfig, { type: "summary" }>;

const FIELD = "w-full rounded-slot border-[1.5px] border-ink-3 bg-canvas px-4 py-3 text-base text-ink outline-none focus:border-action focus-visible:ring-3 focus-visible:ring-action/70";

/**
 * Frecce, Home e Fine dentro un gruppo a scelta singola: spostano il fuoco e la
 * scelta, ma non fanno avanzare il modulo. Si avanza con Invio, spazio, un tocco
 * o "Continua", altrimenti con la tastiera si finirebbe sempre sulla seconda voce.
 */
export function frecceRadio(e: KeyboardEvent<HTMLElement>, scegli: (i: number) => void) {
  const voci = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const ora = voci.indexOf(document.activeElement as HTMLElement);
  if (ora < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
  const n = voci.length;
  const poi =
    e.key === "ArrowDown" || e.key === "ArrowRight" ? (ora + 1) % n
    : e.key === "ArrowUp" || e.key === "ArrowLeft" ? (ora - 1 + n) % n
    : e.key === "Home" ? 0
    : e.key === "End" ? n - 1
    : -1;
  if (poi < 0) return;
  e.preventDefault();
  voci[poi].focus();
  scegli(poi);
}

/** Con Tab si entra nel gruppo una volta sola: sulla voce scelta o sulla prima. */
export const tabRadio = (i: number, scelta: number) => (i === Math.max(0, scelta) ? 0 : -1);

/** Valore salvato come "YYYY-MM-DD | fascia" oppure solo "fascia". */
export function DateStep({ config, value, onChange, labelId, describedBy, invalid }: { config: DateCfg; value: unknown; onChange: OnChange } & Etichette) {
  const cur = typeof value === "string" ? value : "";
  const [date, slot] = cur.includes(" | ") ? cur.split(" | ") : config.askDate ? [cur, ""] : ["", cur];
  const min = new Date(Date.now() + config.minDaysAhead * 864e5).toISOString().slice(0, 10);
  // Si avanza da soli solo toccando una fascia: mentre si scrive la data, il
  // campo cambia a ogni cifra e il passo scapperebbe a metà dell'anno.
  const set = (d: string, s: string, avanza = false) => onChange(config.askDate ? (s ? `${d} | ${s}` : d) : s, avanza && Boolean(s) && (!config.askDate || Boolean(d)));
  const scelta = config.slots.indexOf(slot);
  return (
    <div className="space-y-4">
      {config.askDate && <input type="date" aria-labelledby={labelId} aria-describedby={describedBy} aria-invalid={invalid || undefined} min={min} value={date} onChange={(e) => set(e.target.value, slot)} className={FIELD} />}
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Fascia oraria" aria-describedby={describedBy} aria-invalid={invalid || undefined} onKeyDown={(e) => frecceRadio(e, (i) => set(date, config.slots[i]))}>
        {config.slots.map((s, i) => {
          const on = slot === s;
          const last = i === config.slots.length - 1;
          return (
            <button key={s} type="button" role="radio" aria-checked={on} tabIndex={tabRadio(i, scelta)} onClick={() => set(date, s, true)} className={cn("min-h-11 rounded-slot px-[18px] py-[11px] text-sm font-bold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-action/70 focus-visible:ring-offset-2", on ? "bg-action text-white" : last ? "bg-surface text-ink hover:bg-tonal hover:text-action" : "bg-tonal text-action hover:brightness-95")}>
              {on && <span aria-hidden>✓ </span>}
              {s}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function RatingStep({ config, value, onChange, labelId, describedBy, invalid }: { config: RatingCfg; value: unknown; onChange: OnChange } & Etichette) {
  const cur = typeof value === "number" ? value : 0;
  return (
    <div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby={labelId} aria-describedby={describedBy} aria-invalid={invalid || undefined} onKeyDown={(e) => frecceRadio(e, (i) => onChange(i + 1))}>
        {Array.from({ length: config.max }, (_, i) => i + 1).map((n) => (
          <button key={n} type="button" role="radio" aria-checked={cur === n} tabIndex={tabRadio(n - 1, cur - 1)} aria-label={`${n} su ${config.max}`} onClick={() => onChange(n, true)} className={cn("flex h-12 w-12 items-center justify-center rounded-pill border-[1.5px] text-xl transition-colors outline-none focus-visible:ring-3 focus-visible:ring-action/70", n <= cur ? "border-ink bg-star text-ink" : "border-ink-3 text-ink-2 hover:border-ink")}>
            {/* Piena o vuota: la differenza si vede anche senza il giallo. */}
            {n <= cur ? "★" : "☆"}
          </button>
        ))}
      </div>
      <div className="t-meta mt-2 flex justify-between gap-4"><span>{config.lowLabel}</span><span>{config.highLabel}</span></div>
    </div>
  );
}

function labelFor(step: PublicStep, v: unknown): string {
  const c = step.config;
  const opts = "options" in c ? c.options : [];
  const one = (x: unknown) => opts.find((o) => o.value === String(x))?.label ?? String(x);
  if (Array.isArray(v)) return v.map(one).join(", ");
  return one(v);
}

export function SummaryStep({ config, steps, answers }: { config: SummaryCfg; steps: PublicStep[]; answers: Answers }) {
  const rows = steps.filter((s) => s.config.type !== "contact" && s.config.type !== "summary" && answers[s.key] !== undefined && answers[s.key] !== "").map((s) => ({ key: s.key, title: s.config.title, value: labelFor(s, answers[s.key]) }));
  const service = String(answers.servizio ?? "");
  const est = config.estimates.find((e) => e.serviceSlug === service);
  const fmt = (n: number) => n.toLocaleString("it-IT");
  return (
    <div className="space-y-4">
      {rows.length === 0 && <p className="t-meta rounded-slot border border-line px-4 py-3">Nessuna risposta ancora.</p>}
      {rows.length > 0 && <dl className="divide-y divide-line rounded-slot border border-line">
        {rows.map((r) => (
          <div key={r.key} className="flex justify-between gap-4 px-4 py-2.5 text-sm"><dt className="text-ink-2">{r.title}</dt><dd className="min-w-0 text-right font-semibold [overflow-wrap:anywhere]">{r.value}</dd></div>
        ))}
      </dl>}
      {config.showEstimate && est && (
        <div className="rounded-card bg-tonal p-5">
          <p className="t-kicker text-action">{config.estimateLabel}</p>
          <p className="t-h2 mt-1 text-action">{fmt(est.min)} – {fmt(est.max)} {est.unit}</p>
          <p className="t-meta mt-2">{config.estimateNote}</p>
        </div>
      )}
    </div>
  );
}
