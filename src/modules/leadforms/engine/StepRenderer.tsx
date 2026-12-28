"use client";

// Un solo renderer per frontend e anteprima admin (chiude il bug del plugin
// dove image_select/slider/number funzionavano solo in admin).

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/design/ui";
import { jobOptions, type Answers, type Option, type PublicStep } from "../schema";
import { DateStep, RatingStep, SummaryStep, frecceRadio, tabRadio, type Etichette } from "./ExtraSteps";

type Value = string | string[] | number | undefined;
type OnChange = (v: string | string[] | number, autoAdvance?: boolean) => void;

export function StepRenderer({ step, value, onChange, steps = [], answers = {}, ...et }: { step: PublicStep; value: Value; onChange: OnChange; steps?: PublicStep[]; answers?: Answers } & Etichette) {
  const c = step.config;
  switch (c.type) {
    case "cards":
      return <OptionGrid options={c.options} value={value} multiple={c.multiple} columns={c.columns} onChange={onChange} {...et} />;
    case "multi":
      return <OptionGrid options={c.options} value={value} multiple columns={c.columns} onChange={onChange} {...et} />;
    case "image_select":
      return <ImageGrid options={c.options} value={value} multiple={c.multiple} onChange={onChange} {...et} />;
    case "video":
      return <VideoStep url={c.videoUrl} maxHeight={c.maxHeight} autoplay={c.autoplay} options={c.options} value={value} onChange={onChange} {...et} />;
    case "slider":
      return <SliderStep min={c.min} max={c.max} step={c.step} prefix={c.prefix} suffix={c.suffix} value={typeof value === "number" ? value : (c.defaultValue ?? c.min)} onChange={onChange} {...et} />;
    case "number":
      return <NumberStep min={c.min} max={c.max} step={c.step} prefix={c.prefix} suffix={c.suffix} value={typeof value === "number" ? value : c.defaultValue} onChange={onChange} {...et} />;
    case "select": {
      // "Che lavoro": poche voci, si sceglie con un tocco come su Instapro.
      const lavori = jobOptions(c, answers);
      if (lavori) return <OptionGrid options={lavori} value={value} multiple={false} columns={2} onChange={onChange} {...et} />;
      return c.searchable ? (
        <SearchSelect options={c.options} value={value} placeholder={c.placeholder} onChange={onChange} {...et} />
      ) : (
        <PlainSelect options={c.options} value={value} placeholder={c.placeholder} onChange={onChange} {...et} />
      );
    }
    case "textarea":
      return <TextareaStep value={typeof value === "string" ? value : ""} placeholder={c.placeholder} maxLength={c.maxLength} onChange={onChange} {...et} />;
    case "date":
      return <DateStep config={c} value={value} onChange={onChange} {...et} />;
    case "rating":
      return <RatingStep config={c} value={value} onChange={onChange} {...et} />;
    case "summary":
      return <SummaryStep config={c} steps={steps} answers={answers} />;
    case "contact":
      return null;
  }
}

function selected(value: Value): string[] {
  return Array.isArray(value) ? value : value === undefined ? [] : [String(value)];
}

const CARD =
  "flex w-full items-center gap-3 rounded-slot border-[1.5px] px-4 py-3.5 text-left text-[15px] font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-action/70";
const CARD_ON = "border-action bg-tonal text-action";
const CARD_OFF = "border-line bg-canvas text-ink hover:border-ink/35";

/** Segno di spunta sulla voce scelta: si riconosce anche senza vedere il blu. */
function Spunta({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={cn("h-5 w-5 shrink-0", className)}>
      <path d="M4.5 10.5l3.5 3.5 7.5-8" />
    </svg>
  );
}

function OptionGrid({ options, value, multiple, columns, onChange, labelId, describedBy, invalid }: { options: Option[]; value: Value; multiple: boolean; columns: number; onChange: OnChange } & Etichette) {
  const cur = selected(value);
  const scelta = options.findIndex((o) => cur.includes(o.value));
  const toggle = (v: string) => {
    if (!multiple) return onChange(v, true);
    onChange(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);
  };
  return (
    <div
      className={cn("grid gap-2.5", columns >= 3 ? "sm:grid-cols-3" : columns === 2 ? "sm:grid-cols-2" : "")}
      role={multiple ? "group" : "radiogroup"}
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      aria-invalid={(!multiple && invalid) || undefined}
      onKeyDown={multiple ? undefined : (e) => frecceRadio(e, (i) => onChange(options[i].value))}
    >
      {options.map((o, i) => {
        const on = cur.includes(o.value);
        return (
          <button key={o.value} type="button" role={multiple ? "checkbox" : "radio"} aria-checked={on} tabIndex={multiple ? undefined : tabRadio(i, scelta)} onClick={() => toggle(o.value)} className={cn(CARD, on ? CARD_ON : CARD_OFF)}>
            {o.icon && <span aria-hidden className="text-xl">{o.icon}</span>}
            <span className="min-w-0 flex-1">
              {o.label}
              {o.description && <span className="t-meta block font-medium">{o.description}</span>}
            </span>
            {multiple ? (
              <span aria-hidden className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-[1.5px]", on ? "border-action bg-action text-white" : "border-ink-3")}>{on && <Spunta className="h-4 w-4" />}</span>
            ) : (
              // Lo spazio c'è sempre: scegliendo, il testo non si sposta.
              <Spunta className={on ? undefined : "invisible"} />
            )}
          </button>
        );
      })}
    </div>
  );
}

function ImageGrid({ options, value, multiple, onChange, labelId, describedBy, invalid }: { options: Option[]; value: Value; multiple: boolean; onChange: OnChange } & Etichette) {
  const cur = selected(value);
  const scelta = options.findIndex((o) => cur.includes(o.value));
  const toggle = (v: string) => {
    if (!multiple) return onChange(v, true);
    onChange(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);
  };
  return (
    <div
      className="grid grid-cols-2 gap-3 sm:grid-cols-3"
      role={multiple ? "group" : "radiogroup"}
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      aria-invalid={(!multiple && invalid) || undefined}
      onKeyDown={multiple ? undefined : (e) => frecceRadio(e, (i) => onChange(options[i].value))}
    >
      {options.map((o, i) => {
        const on = cur.includes(o.value);
        return (
          <button key={o.value} type="button" role={multiple ? "checkbox" : "radio"} aria-checked={on} tabIndex={multiple ? undefined : tabRadio(i, scelta)} onClick={() => toggle(o.value)} className={cn("relative overflow-hidden rounded-card border-[1.5px] text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-action/70", on ? "border-action" : "border-line hover:border-ink/35")}>
            {on && (
              <span aria-hidden className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-pill bg-action text-white ring-2 ring-canvas">
                <Spunta />
              </span>
            )}
            {o.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={o.imageUrl} alt="" className="aspect-[4/3] w-full object-cover" />
            ) : (
              <div className="aspect-[4/3] w-full bg-surface" />
            )}
            <span className={cn("block px-3 py-2.5 text-sm font-semibold", on ? "bg-tonal text-action" : "text-ink")}>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function youtubeId(url: string): string | null {
  const m = url.match(/(?:youtu\.be\/|v=|\/embed\/|\/shorts\/)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
}

function VideoStep({ url, maxHeight, autoplay, options, value, onChange, ...et }: { url: string; maxHeight?: number; autoplay: boolean; options: Option[]; value: Value; onChange: OnChange } & Etichette) {
  const [muted, setMuted] = useState(true);
  const yt = youtubeId(url);
  const style = maxHeight ? { maxHeight } : undefined;
  return (
    <div>
      <div className="relative overflow-hidden rounded-card bg-ink" style={style}>
        {yt ? (
          <iframe
            key={muted ? "m" : "u"}
            title="Video"
            className="aspect-video w-full"
            src={`https://www.youtube-nocookie.com/embed/${yt}?autoplay=${autoplay ? 1 : 0}&mute=${muted ? 1 : 0}&playsinline=1&rel=0`}
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <video className="aspect-video w-full" src={url} autoPlay={autoplay} muted={muted} playsInline controls />
        )}
        {muted && (
          <button type="button" onClick={() => setMuted(false)} className="absolute right-3 bottom-3 min-h-11 rounded-pill bg-canvas/90 px-3.5 py-2 text-xs font-bold text-ink shadow-card">
            Attiva audio
          </button>
        )}
      </div>
      {options.length > 0 && (
        <div className="mt-5">
          <OptionGrid options={options} value={value} multiple={false} columns={2} onChange={onChange} {...et} />
        </div>
      )}
    </div>
  );
}

function SliderStep({ min, max, step, prefix, suffix, value, onChange, labelId, describedBy, invalid }: { min: number; max: number; step: number; prefix?: string; suffix?: string; value: number; onChange: OnChange } & Etichette) {
  return (
    <div>
      <p className="t-h2 text-action">
        {prefix}
        {value.toLocaleString("it-IT")}
        {suffix}
      </p>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 h-11 w-full accent-[var(--color-action)]" aria-labelledby={labelId} aria-describedby={describedBy} aria-invalid={invalid || undefined} aria-valuetext={`${prefix ?? ""}${value.toLocaleString("it-IT")}${suffix ?? ""}`} />
      <div className="t-meta mt-1 flex justify-between">
        <span>
          {prefix}
          {min.toLocaleString("it-IT")}
          {suffix}
        </span>
        <span>
          {prefix}
          {max.toLocaleString("it-IT")}
          {suffix}
        </span>
      </div>
    </div>
  );
}

function NumberStep({ min, max, step, prefix, suffix, value, onChange, labelId, describedBy }: { min: number; max: number; step: number; prefix?: string; suffix?: string; value: number; onChange: OnChange } & Etichette) {
  const set = (n: number) => onChange(Math.min(max, Math.max(min, n)));
  const btn = "flex h-12 w-12 items-center justify-center rounded-pill border-[1.5px] border-ink-3 text-xl font-bold hover:border-ink outline-none focus-visible:ring-3 focus-visible:ring-action/70 aria-disabled:opacity-40";
  return (
    <div className="flex items-center gap-4" role="group" aria-labelledby={labelId} aria-describedby={describedBy}>
      {/* aria-disabled e non disabled: arrivati al limite, il fuoco resta sul bottone. */}
      <button type="button" className={btn} onClick={() => set(value - step)} aria-disabled={value <= min} aria-label="Diminuisci">
        −
      </button>
      <p className="t-h2 min-w-24 text-center" aria-live="polite" aria-atomic="true">
        {prefix}
        {value.toLocaleString("it-IT")}
        {suffix}
      </p>
      <button type="button" className={btn} onClick={() => set(value + step)} aria-disabled={value >= max} aria-label="Aumenta">
        +
      </button>
    </div>
  );
}

const FIELD =
  "w-full rounded-slot border-[1.5px] border-ink-3 bg-canvas px-4 py-3 text-base text-ink outline-none placeholder:text-ink-2 focus:border-action focus-visible:ring-3 focus-visible:ring-action/70";

function PlainSelect({ options, value, placeholder, onChange, labelId, describedBy, invalid }: { options: Option[]; value: Value; placeholder?: string; onChange: OnChange } & Etichette) {
  return (
    // Niente avanzamento automatico: su Windows le frecce cambiano la voce a menu
    // chiuso, e il passo se ne andrebbe alla prima freccia.
    <select className={FIELD} aria-labelledby={labelId} aria-describedby={describedBy} aria-invalid={invalid || undefined} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder ?? "Scegli..."}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/**
 * Campo di ricerca con elenco sempre aperto (combobox ARIA). Il fuoco resta nel
 * campo e le frecce scorrono le voci: con Tab si va dritti a "Continua", senza
 * attraversare una per una decine di categorie o città.
 */
function SearchSelect({ options, value, placeholder, onChange, labelId, describedBy, invalid }: { options: Option[]; value: Value; placeholder?: string; onChange: OnChange } & Etichette) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const cur = typeof value === "string" ? value : "";
  const current = options.find((o) => o.value === cur);
  const [q, setQ] = useState("");
  const [attiva, setAttiva] = useState(-1);
  const needle = q.trim().toLowerCase();
  const list = useMemo(() => {
    // Cerca anche nelle parole chiave: un comune minore trova il suo capoluogo.
    const src = needle ? options.filter((o) => o.label.toLowerCase().includes(needle) || o.keywords?.some((k) => k.toLowerCase().includes(needle))) : options;
    return src;
  }, [needle, options]);
  const via = (o: Option) => (needle && !o.label.toLowerCase().includes(needle) ? o.keywords?.find((k) => k.toLowerCase().includes(needle)) : undefined);

  // La voce raggiunta con le frecce resta sempre in vista dentro l'elenco.
  useEffect(() => {
    if (attiva >= 0) document.getElementById(`${id}-${attiva}`)?.scrollIntoView({ block: "nearest" });
  }, [attiva, id]);

  // Il numero di risultati si annuncia quando si smette di scrivere, non a ogni lettera.
  const [annuncio, setAnnuncio] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setAnnuncio(!needle ? "" : list.length === 0 ? "Nessun risultato" : list.length === 1 ? "1 risultato" : `${list.length} risultati`), 500);
    return () => window.clearTimeout(t);
  }, [needle, list.length]);

  function tasti(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    const n = list.length;
    if (e.key === "ArrowDown" && n) setAttiva((attiva + 1) % n);
    else if (e.key === "ArrowUp" && n) setAttiva(attiva <= 0 ? n - 1 : attiva - 1);
    else if (e.key === "Enter" && list[attiva]) onChange(list[attiva].value, true);
    else if (e.key === "Escape" && q) {
      setQ("");
      setAttiva(-1);
    } else return;
    e.preventDefault();
  }

  return (
    <div>
      {current && (
        <p className="mb-3 inline-flex items-center gap-1 rounded-pill bg-tonal pl-3.5 text-sm font-bold text-action">
          <span aria-hidden>✓</span> {current.label}
          <button
            type="button"
            onClick={() => {
              onChange("");
              campo.current?.focus();
            }}
            aria-label={`Togli ${current.label}`}
            className="flex h-11 w-11 items-center justify-center rounded-pill text-lg outline-none hover:text-action-hover focus-visible:ring-3 focus-visible:ring-action/70"
          >
            ×
          </button>
        </p>
      )}
      <input
        ref={campo}
        type="text"
        inputMode="search"
        enterKeyHint="search"
        role="combobox"
        aria-expanded={list.length > 0}
        aria-controls={`${id}-elenco`}
        aria-autocomplete="list"
        aria-activedescendant={list[attiva] ? `${id}-${attiva}` : undefined}
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        className={FIELD}
        placeholder={placeholder ?? "Cerca..."}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          // Scrivendo si evidenzia il primo risultato: basta Invio per prenderlo.
          setAttiva(e.target.value.trim() ? 0 : -1);
        }}
        onKeyDown={tasti}
        autoComplete="off"
      />
      {/* tabIndex -1: senza, Tab si fermerebbe anche sul riquadro che scorre. */}
      <div tabIndex={-1} className="mt-2 max-h-72 overflow-auto rounded-slot border border-line">
        <ul id={`${id}-elenco`} role="listbox" aria-labelledby={labelId}>
          {list.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={o.value === cur}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onChange(o.value, true)}
              className={cn("flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left text-[15px] hover:bg-surface", o.value === cur && "bg-tonal text-action", i === attiva && "rounded-slot ring-2 ring-inset ring-action")}
            >
              <span className="min-w-0 font-semibold">
                {o.label}
                {via(o) && <span className="ml-2 font-normal text-ink-2">include {via(o)}</span>}
              </span>
              {o.description && <span className="t-meta">{o.description}</span>}
              {o.value === cur && <Spunta />}
            </li>
          ))}
        </ul>
        {list.length === 0 && <p className="t-meta px-4 py-3">Nessun risultato per “{q}”.</p>}
      </div>
      <p role="status" className="sr-only">
        {annuncio}
      </p>
    </div>
  );
}

function TextareaStep({ value, placeholder, maxLength, onChange, labelId, describedBy, invalid }: { value: string; placeholder?: string; maxLength: number; onChange: OnChange } & Etichette) {
  const contaId = useId();
  return (
    <div>
      <textarea aria-labelledby={labelId} aria-describedby={[describedBy, contaId].filter(Boolean).join(" ")} aria-invalid={invalid || undefined} className={cn(FIELD, "min-h-36 resize-y")} placeholder={placeholder} value={value} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />
      <p id={contaId} className="t-meta mt-1 text-right">
        <span aria-hidden>
          {value.length}/{maxLength}
        </span>
        <span className="sr-only">Massimo {maxLength} caratteri.</span>
      </p>
    </div>
  );
}
